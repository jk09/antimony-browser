import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { closedPage, followSystemPage } from '../../../shared/system-page'
import { MAX_NOTE, SNIPPET_END, SNIPPET_START, type HistoryPage, type SearchResult } from '../ipc'
import { useOpenPage } from './useOpenPage'

const SEARCH_DELAY_MS = 200

/** "12 s", "4 min", "1 h 20 min". */
export function formatDwell(ms: number): string {
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`
}

/** The site's first letter, for a page without a picture. */
const siteLetter = (url: string) => bare(url).charAt(0).toUpperCase()

export const bare = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, '')

/** The snippet with matched words in <mark>. */
function Snippet({ text }: { text: string }) {
  const parts = text.split(SNIPPET_START)
  return (
    <p className="history-snippet">
      {parts.map((part, index) => {
        if (index === 0) return part
        const [marked = '', rest = ''] = part.split(SNIPPET_END)
        return (
          <span key={index}>
            <mark>{marked}</mark>
            {rest}
          </span>
        )
      })}
    </p>
  )
}

export function NoteEditor({
  initial,
  label,
  onSave,
  onCancel,
}: {
  initial: string
  label: string
  onSave: (note: string | null) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState(initial)
  // A page without a note isn't a bookmark, so an empty new one gets a word.
  const save = () => onSave(draft.trim() ? draft : initial ? null : 'Bookmark')
  return (
    <form
      className="history-note-form"
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <textarea
        aria-label={label}
        value={draft}
        maxLength={MAX_NOTE}
        rows={3}
        autoFocus
        placeholder="What matters on this page? Leave it empty to just bookmark the page."
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            save()
          }
        }}
      />
      <div className="history-note-buttons">
        <button type="submit">{draft.trim() || initial ? 'Save note' : 'Bookmark'}</button>
        {initial && (
          <button type="button" onClick={() => onSave(null)}>
            Remove note
          </button>
        )}
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}

interface RowProps {
  page: HistoryPage
  openPage: (url: string) => void
  onChanged: () => void
}

function HistoryRow({ page, openPage, onChanged }: RowProps) {
  const api = window.antimony
  // undefined while loading; null when there is no picture.
  const [thumbnail, setThumbnail] = useState<string | null | undefined>()
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    if (!page.hasScreenshot) return
    let stale = false
    api.history
      .screenshot(page.id)
      .then((url) => {
        if (!stale) setThumbnail(url)
      })
      .catch((reason: unknown) => {
        console.error(reason)
        if (!stale) setThumbnail(null)
      })
    return () => {
      stale = true
    }
  }, [api, page.id, page.hasScreenshot])

  const saveNote = (note: string | null) => {
    api.history
      .setNote(page.id, note)
      .then(() => {
        setEditing(false)
        onChanged()
      })
      .catch((reason: unknown) => console.error(reason))
  }

  const title = page.title || bare(page.url)
  return (
    <li className="history-row">
      <div className="history-thumb" aria-hidden="true">
        {thumbnail && <img src={thumbnail} alt="" />}
        {(!page.hasScreenshot || thumbnail === null) && (
          <span className="history-letter">{siteLetter(page.url)}</span>
        )}
      </div>
      <div className="history-main">
        <button
          type="button"
          className="history-open"
          title={page.url}
          onClick={() => openPage(page.url)}
        >
          {title}
        </button>
        <span className="history-meta">
          {bare(page.url)} · {new Date(page.lastVisitAt).toLocaleString()} ·{' '}
          {page.visitCount === 1 ? '1 visit' : `${page.visitCount} visits`}
          {page.dwellMs >= 1000 && ` · ${formatDwell(page.dwellMs)}`}
        </span>
        {page.note && !editing && <p className="history-note">📌 {page.note}</p>}
        {page.snippet ? (
          <Snippet text={page.snippet} />
        ) : (
          (page.summary ?? page.description) && (
            <p className="history-snippet">{page.summary ?? page.description}</p>
          )
        )}
        {editing ? (
          <NoteEditor
            initial={page.note ?? ''}
            label={`Note for ${title}`}
            onSave={saveNote}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <div className="history-actions">
            <button type="button" onClick={() => setEditing(true)}>
              {page.note ? 'Edit note' : 'Add note'}
            </button>
            <button
              type="button"
              className="history-delete"
              aria-label={`Delete ${title} from history`}
              onClick={() =>
                void api.history
                  .delete(page.id)
                  .then(onChanged)
                  .catch((reason: unknown) => console.error(reason))
              }
            >
              Delete
            </button>
          </div>
        )}
      </div>
    </li>
  )
}

/**
 * The History page over the page area: one search (words as you type, Enter adds pages related by
 * meaning) and bookmarks (pages with a note). Opened by /history and closed with × or Escape.
 */
export function HistoryView() {
  const api = window.antimony
  const openPage = useOpenPage()
  const [page, setPage] = useState(closedPage)
  const { open } = page
  /** Opened with a search: the keyboard stays in the prompt, where it was typed. */
  const keepFocus = useRef(false)
  const [query, setQuery] = useState('')
  const [bookmarked, setBookmarked] = useState(false)
  const [result, setResult] = useState<SearchResult | null>(null)
  const [relating, setRelating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Bumped to search again after a change in history.
  const [request, setRequest] = useState(0)
  const search = useRef<HTMLInputElement>(null)

  useEffect(
    () =>
      api.history.onOpen((openRequest) => {
        // NoteView's.
        if (openRequest.note) return
        keepFocus.current = Boolean(openRequest.query)
        api.stacks.openSystemPage('history').catch((reason: unknown) => console.error(reason))
        setError(null)
        if (openRequest.query !== undefined) setQuery(openRequest.query)
        setRequest((n) => n + 1)
      }),
    [api],
  )
  useEffect(() => api.history.onChanged(() => setRequest((n) => n + 1)), [api])

  const run = useCallback(
    (related: boolean) => {
      let stale = false
      if (related) setRelating(true)
      api.history
        .search({ query, related, bookmarked })
        .then((found) => {
          if (stale) return
          setResult(found)
          setError(null)
        })
        .catch((reason: unknown) => {
          if (!stale) setError(reason instanceof Error ? reason.message : String(reason))
        })
        .finally(() => {
          if (related && !stale) setRelating(false)
        })
      return () => {
        stale = true
        if (related) setRelating(false)
      }
    },
    [api, query, bookmarked],
  )

  // Matching words follows typing. It never asks the model.
  const typing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    if (!open) return
    let cancel = () => {}
    typing.current = setTimeout(() => {
      cancel = run(false)
    }, SEARCH_DELAY_MS)
    return () => {
      clearTimeout(typing.current)
      cancel()
    }
  }, [open, request, run])

  // Enter also asks the model for related pages; another query or filter makes its answer stale.
  const cancelRelated = useRef<(() => void) | null>(null)
  useEffect(() => () => cancelRelated.current?.(), [run])
  const submit = () => {
    clearTimeout(typing.current)
    cancelRelated.current?.()
    cancelRelated.current = null
    // The word matches show at once, the merged list when the model has answered.
    const cancelWords = run(false)
    if (!query.trim()) return
    const cancelAnswer = run(true)
    cancelRelated.current = () => {
      cancelWords()
      cancelAnswer()
    }
  }

  const close = () => {
    api.stacks.closeSystemPage('history').catch((reason: unknown) => console.error(reason))
  }
  useEffect(
    () => followSystemPage(api.stacks, 'history', setPage, () => cancelRelated.current?.()),
    [api],
  )
  useEffect(() => {
    if (page.shown && !keepFocus.current) search.current?.focus()
    if (page.shown) keepFocus.current = false
  }, [page.shown, page.asked])

  if (!open) return null

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    }
  }

  return (
    <section
      className="system-page history-view"
      hidden={!page.shown}
      aria-label="History"
      onKeyDown={onKeyDown}
    >
      <header className="history-header">
        <h2>{bookmarked ? 'Bookmarks' : 'History'}</h2>
        <div className="history-views" role="group" aria-label="History view">
          <button type="button" aria-pressed="true">
            Pages
          </button>
          <button
            type="button"
            aria-pressed="false"
            title="Every stack, closed ones too, with pictures of its pages (/history-stacks)"
            onClick={() => {
              api.stacks
                .requestHistory(query)
                .then(close)
                .catch((reason: unknown) => console.error(reason))
            }}
          >
            Stacks
          </button>
        </div>
        <button
          type="button"
          className="assistant-hide"
          aria-label="Close history"
          title="Close history (Esc)"
          onClick={close}
        >
          ×
        </button>
      </header>
      <form
        className="history-search"
        role="search"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <input
          ref={search}
          type="search"
          aria-label="Search history"
          placeholder="Search history"
          title="Enter also finds related pages with the selected model (titles, addresses, summaries and notes of pages in history are sent to it)"
          value={query}
          maxLength={500}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="history-filters">
          <span className="history-hint">
            {relating
              ? 'Looking for related pages…'
              : query.trim() && 'Enter also finds related pages'}
          </span>
          <label>
            <input
              type="checkbox"
              checked={bookmarked}
              onChange={(event) => setBookmarked(event.target.checked)}
            />
            Bookmarks
          </label>
        </div>
      </form>
      {error && (
        <p className="history-notice error" role="alert">
          {error}
        </p>
      )}
      {result?.notice && <p className="history-notice">{result.notice}</p>}
      {result && !relating && result.pages.length === 0 && (
        <p className="history-notice">
          {bookmarked ? 'No noted pages match.' : 'No pages in history match.'}
        </p>
      )}
      <ul className="history-results" aria-label="History results">
        {result?.pages.map((page) => (
          <HistoryRow
            key={page.id}
            page={page}
            openPage={openPage}
            onChanged={() => setRequest((n) => n + 1)}
          />
        ))}
      </ul>
    </section>
  )
}
