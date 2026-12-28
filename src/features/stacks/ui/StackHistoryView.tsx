import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { closedPage, followSystemPage } from '../../../shared/system-page'
import type { AgentState } from '../../agent/ipc'
import {
  MAX_STACK_QUERY,
  MAX_SUMMARIZED_STACKS,
  type RecordedPage,
  type RecordedStack,
  type StackCover,
} from '../ipc'
import { searchPages } from '../shared/search'
import { StackBadge } from './StackBadge'

const SEARCH_DELAY_MS = 150

const bare = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, '')
const counted = (count: number, what: string) => `${count} ${what}${count === 1 ? '' : 's'}`
const report = (reason: unknown) => console.error(reason)
const nameOf = (stack: RecordedStack) => stack.name || stack.title

const badgeOf = ({ color, icon }: RecordedStack) =>
  color && icon ? <StackBadge color={color} icon={icon} /> : null

const stateOf = ({ closedAt }: RecordedStack) =>
  closedAt === null ? 'open' : `closed ${new Date(closedAt).toLocaleDateString()}`

/** Whether an element is, or has been, in or near the visible area. */
function useNear(box: RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (near || !box.current) return
    const observer = new IntersectionObserver(
      (entries) => entries.some((entry) => entry.isIntersecting) && setNear(true),
      { rootMargin: '200px' },
    )
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [near, box])
  return near
}

/** The letter of a page's site, where there is no picture of it. */
const Letter = ({ url }: { url: string }) => (
  <span className="history-letter">{bare(url).charAt(0).toUpperCase()}</span>
)

/** The few pictures of a stack's square, asked for when it first comes into view. */
function Covers({ stack }: { stack: RecordedStack }) {
  const api = window.antimony
  const box = useRef<HTMLSpanElement>(null)
  const near = useNear(box)
  const [covers, setCovers] = useState<StackCover[]>([])

  // Asked again when the stack was used, which may have added pages and pictures.
  useEffect(() => {
    if (!near) return
    let stale = false
    api.stacks
      .historyCovers(stack.id)
      .then((found) => {
        if (!stale) setCovers(found)
      })
      .catch(report)
    return () => {
      stale = true
    }
  }, [api, near, stack.id, stack.pages, stack.lastUsedAt])

  return (
    <span className="stack-covers" data-count={covers.length} ref={box} aria-hidden="true">
      {covers.map(({ id, url, picture }) => (
        <span key={id} className="stack-cover">
          {picture ? <img src={picture} alt="" /> : <Letter url={url} />}
        </span>
      ))}
    </span>
  )
}

/** A page's picture, asked for when its card first comes into view; its site's letter without one. */
function Picture({ stackId, page }: { stackId: string; page: RecordedPage }) {
  const api = window.antimony
  const box = useRef<HTMLDivElement>(null)
  const near = useNear(box)
  // undefined while loading; null when there is no picture.
  const [picture, setPicture] = useState<string | null | undefined>()

  // Asked again after another visit, which may have taken a new one.
  useEffect(() => {
    if (!near) return
    let stale = false
    api.stacks
      .historyPicture(stackId, page.id)
      .catch((reason: unknown) => {
        report(reason)
        return null
      })
      .then((url) => {
        if (!stale) setPicture(url)
      })
      .catch(report)
    return () => {
      stale = true
    }
  }, [api, near, stackId, page.id, page.lastVisitedAt])

  return (
    <div className="stack-page-picture" ref={box} aria-hidden="true">
      {picture && <img src={picture} alt="" />}
      {picture === null && <Letter url={page.url} />}
    </div>
  )
}

/**
 * The stack history, the other view of /history: a square for every stack ever open, and pictures
 * of all pages of the one picked. Restores closed stacks and pages. Shown over the page area (the page view
 * is hidden meanwhile); opened by /history-stacks or Stacks in /history, closed with × or Escape
 * (which first goes back from a stack to the squares).
 */
export function StackHistoryView() {
  const api = window.antimony
  const [page, setPage] = useState(closedPage)
  const { open } = page
  const [query, setQuery] = useState('')
  const [stacks, setStacks] = useState<RecordedStack[] | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [pages, setPages] = useState<{ stackId: string; list: RecordedPage[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  // Bumped to read again after stacks changed.
  const [request, setRequest] = useState(0)
  const [writing, setWriting] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const squares = useRef(new Map<string, HTMLButtonElement>())

  const fail = useCallback((reason: unknown) => {
    setError(reason instanceof Error ? reason.message : String(reason))
  }, [])

  useEffect(
    () =>
      api.stacks.onOpenHistory((text) => {
        api.stacks.openSystemPage('stack-history').catch(report)
        setQuery(text)
        setSelectedId(null)
        setError(null)
        setRequest((n) => n + 1)
      }),
    [api],
  )
  // Keyboard focus goes into the page, so Escape closes it (as on the Recall page).
  useEffect(() => {
    if (page.shown) (back.current ?? field.current)?.focus()
  }, [page.shown, page.asked])
  useEffect(
    () =>
      followSystemPage(api.stacks, 'stack-history', setPage, () => {
        setStacks(null)
        setSelectedId(null)
        setPages(null)
      }),
    [api],
  )
  useEffect(() => {
    const follow = (state: AgentState) => setRunning(state.status !== 'idle')
    api.agent.state().then(follow).catch(report)
    return api.agent.onStateChanged(follow)
  }, [api])
  useEffect(
    () => (open ? api.stacks.onChanged(() => setRequest((n) => n + 1)) : undefined),
    [api, open],
  )

  useEffect(() => {
    if (!open) return
    let stale = false
    const timer = setTimeout(() => {
      api.stacks
        .history(query)
        .then((found) => {
          if (!stale) setStacks(found)
        })
        .catch((reason: unknown) => {
          if (!stale) fail(reason)
        })
    }, SEARCH_DELAY_MS)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [api, open, query, request, fail])

  // The squares show until one is picked, and again when the picked stack is gone.
  const selected = stacks?.find((stack) => stack.id === selectedId) ?? null
  const shownId = selected?.id ?? null

  useEffect(() => {
    if (!open || shownId === null) return
    let stale = false
    api.stacks
      .historyPages(shownId)
      .then((list) => {
        if (!stale) setPages({ stackId: shownId, list })
      })
      .catch((reason: unknown) => {
        if (!stale) fail(reason)
      })
    return () => {
      stale = true
    }
  }, [api, open, shownId, request, fail])

  // Focus follows from a square into its stack and back, so Escape and Tab keep working.
  const lastShown = useRef<string | null>(null)
  useEffect(() => {
    const previous = lastShown.current
    lastShown.current = shownId
    if (shownId !== null) back.current?.focus()
    else if (previous !== null && document.activeElement !== field.current) {
      ;(squares.current.get(previous) ?? field.current)?.focus()
    }
  }, [shownId])

  if (!open) return null

  const close = () => {
    api.stacks.closeSystemPage('stack-history').catch(report)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      if (selected) setSelectedId(null)
      else close()
    }
  }
  const go = (action: Promise<void>) => void action.catch(fail)

  const all = selected && pages?.stackId === selected.id ? pages.list : null
  // A stack found by its name shows all its pages, one found by its pages those that match.
  const shown =
    all && selected && !selected.named ? searchPages(all, query).map((at) => all[at]!) : all
  const unwritten = (stacks ?? [])
    .filter((stack) => !stack.summarized)
    .slice(0, MAX_SUMMARIZED_STACKS)
  const writeSummaries = () => {
    setWriting(true)
    setError(null)
    api.stacks
      .summarizeHistory(unwritten.map((stack) => stack.id))
      .catch(fail)
      .finally(() => setWriting(false))
  }
  const blocked = running ? 'Stop the assistant first to open a stack' : undefined

  return (
    <section
      className="system-page recall-view stack-history"
      hidden={!page.shown}
      aria-label="Stack history"
      onKeyDown={onKeyDown}
    >
      <header className="recall-header">
        <h2>History</h2>
        <div className="history-views" role="group" aria-label="History view">
          <button
            type="button"
            aria-pressed="false"
            title="Every page you visited (/history)"
            onClick={() => void api.history.requestOpen({ query }).then(close).catch(fail)}
          >
            Pages
          </button>
          <button type="button" aria-pressed="true">
            Stacks
          </button>
        </div>
        <button
          type="button"
          className="assistant-hide"
          aria-label="Close stack history"
          title="Close stack history (Esc)"
          onClick={close}
        >
          ×
        </button>
      </header>
      <input
        ref={field}
        type="search"
        aria-label="Search stack history"
        placeholder="Search stacks and their pages"
        value={query}
        maxLength={MAX_STACK_QUERY}
        onChange={(event) => {
          setQuery(event.target.value)
          setSelectedId(null)
        }}
      />
      {error && (
        <p className="recall-notice error" role="alert">
          {error}
        </p>
      )}
      {stacks?.length === 0 && (
        <p className="recall-notice">
          {query.trim() ? 'No stack or page matches.' : 'No stacks yet.'}
        </p>
      )}
      {!selected && (unwritten.length > 0 || writing) && (
        <div className="stack-history-write">
          <button type="button" disabled={writing} onClick={writeSummaries}>
            {writing ? 'Writing summaries…' : 'Write summaries'}
          </button>
          {!writing && (
            <span className="recall-hint">
              Sends the names, page titles and sites of {counted(unwritten.length, 'stack')} to the
              selected model.
            </span>
          )}
        </div>
      )}
      <div className="stack-history-body">
        <ul className="stack-squares" aria-label="Stacks" hidden={selected !== null}>
          {stacks?.map((stack) => (
            <li key={stack.id}>
              <button
                type="button"
                className="stack-square"
                ref={(element) => {
                  if (element) squares.current.set(stack.id, element)
                  else squares.current.delete(stack.id)
                }}
                title={`${nameOf(stack)}\n${stack.summary}`}
                onClick={() => setSelectedId(stack.id)}
              >
                <Covers stack={stack} />
                <span className="stack-square-name">
                  {badgeOf(stack)}
                  <span className="stack-history-name">{nameOf(stack)}</span>
                </span>
                <span className="stack-history-meta">
                  {counted(stack.pages, 'tab')} · {stateOf(stack)}
                </span>
                <span className="stack-square-summary">{stack.summary}</span>
              </button>
            </li>
          ))}
        </ul>
        {selected && (
          <div className="stack-history-detail">
            <div className="stack-history-title">
              <button type="button" ref={back} onClick={() => setSelectedId(null)}>
                ‹ All stacks
              </button>
              {badgeOf(selected)}
              <h3>{nameOf(selected)}</h3>
              <button
                type="button"
                className="stack-history-restore"
                disabled={running}
                title={blocked}
                onClick={() => go(api.stacks.restore(selected.id))}
              >
                {selected.closedAt === null ? 'Switch to stack' : 'Restore stack'}
              </button>
              {selected.closedAt !== null && (
                <button
                  type="button"
                  className="stack-history-delete"
                  title="Delete this stack from the stack history; its pages stay in history"
                  onClick={() => void api.stacks.deleteRecord(selected.id).catch(fail)}
                >
                  Delete
                </button>
              )}
              {all && shown && shown.length < all.length && (
                <span className="recall-hint">
                  {shown.length} of {counted(all.length, 'tab')} match
                </span>
              )}
            </div>
            <p className="recall-hint">
              {counted(selected.pages, 'tab')} · {stateOf(selected)} · {selected.summary}
            </p>
            <ul className="stack-pages" aria-label={`Pages of ${nameOf(selected)}`}>
              {shown?.map((page) => (
                <li key={`${selected.id} ${page.id}`}>
                  <button
                    type="button"
                    className="stack-page"
                    disabled={running}
                    title={blocked ?? `${page.title || bare(page.url)}\n${page.url}`}
                    onClick={() => go(api.stacks.restorePage(selected.id, page.id))}
                  >
                    <Picture stackId={selected.id} page={page} />
                    <span className="stack-page-title">{page.title || bare(page.url)}</span>
                    <span className="stack-page-url">{bare(page.url)}</span>
                    <span className="stack-history-meta">
                      {new Date(page.lastVisitedAt).toLocaleString()}
                      {page.closed && ' · closed'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}
