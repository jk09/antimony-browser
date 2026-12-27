import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { AgentState } from '../../agent/ipc'
import { MAX_STACK_QUERY, type RecordedPage, type RecordedStack } from '../ipc'
import { searchPages } from '../shared/search'
import { StackBadge } from './StackBadge'

const SEARCH_DELAY_MS = 150

const bare = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, '')
const pagesText = (count: number) => (count === 1 ? '1 page' : `${count} pages`)
const report = (reason: unknown) => console.error(reason)
const nameOf = (stack: RecordedStack) => stack.name || stack.title

const badgeOf = ({ color, icon }: RecordedStack) =>
  color && icon ? <StackBadge color={color} icon={icon} /> : null

/** A page's picture, asked for when its card first comes into view; its site's letter without one. */
function Picture({ stackId, page }: { stackId: string; page: RecordedPage }) {
  const api = window.antimony
  const box = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined')
  // undefined while loading; null when there is no picture.
  const [picture, setPicture] = useState<string | null | undefined>()

  useEffect(() => {
    if (near || !box.current) return
    const observer = new IntersectionObserver(
      (entries) => entries.some((entry) => entry.isIntersecting) && setNear(true),
      { rootMargin: '200px' },
    )
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [near])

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
      {picture === null && (
        <span className="history-letter">{bare(page.url).charAt(0).toUpperCase()}</span>
      )}
    </div>
  )
}

/**
 * The stack history, the other view of /history: every stack ever open, and pictures of all pages
 * of the selected one. Restores closed stacks and pages. Shown over the page area (the page view
 * is hidden meanwhile); opened by /history-stacks or Stacks in /history, closed with × or Escape.
 */
export function StackHistoryView() {
  const api = window.antimony
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [stacks, setStacks] = useState<RecordedStack[] | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [pages, setPages] = useState<{ stackId: string; list: RecordedPage[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  // Bumped to read again after stacks changed.
  const [request, setRequest] = useState(0)
  const field = useRef<HTMLInputElement>(null)

  const fail = useCallback((reason: unknown) => {
    setError(reason instanceof Error ? reason.message : String(reason))
  }, [])

  useEffect(
    () =>
      api.stacks.onOpenHistory((text) => {
        setOpen(true)
        setQuery(text)
        setSelectedId(null)
        setError(null)
        setRequest((n) => n + 1)
        field.current?.focus()
      }),
    [api],
  )
  // Keyboard focus goes into the page, so Escape closes it (as on the Recall page).
  useEffect(() => {
    if (open) field.current?.focus()
  }, [open])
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

  // The first stack shows until one is picked, and again when the picked one is gone.
  const selected = stacks?.find((stack) => stack.id === selectedId) ?? stacks?.[0] ?? null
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

  if (!open) return null

  const close = () => {
    setOpen(false)
    setStacks(null)
    setPages(null)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    }
  }
  const leaveBy = (action: Promise<void>) => void action.then(close).catch(fail)

  const all = selected && pages?.stackId === selected.id ? pages.list : null
  // A stack found by its name shows all its pages, one found by its pages those that match.
  const shown =
    all && selected && !selected.named ? searchPages(all, query).map((at) => all[at]!) : all
  const blocked = running ? 'Stop the assistant first to open a stack' : undefined

  return (
    <section className="recall-view stack-history" aria-label="Stack history" onKeyDown={onKeyDown}>
      <header className="recall-header">
        <h2>History</h2>
        <div className="history-views" role="group" aria-label="History view">
          <button
            type="button"
            aria-pressed="false"
            title="Every page you visited (/history)"
            onClick={() => leaveBy(api.history.requestOpen({ query }))}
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
        onChange={(event) => setQuery(event.target.value)}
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
      <div className="stack-history-body">
        <ul className="stack-history-list" aria-label="Stacks">
          {stacks?.map((stack) => (
            <li key={stack.id}>
              <button
                type="button"
                aria-current={stack.id === shownId}
                title={nameOf(stack)}
                onClick={() => setSelectedId(stack.id)}
              >
                {badgeOf(stack)}
                <span className="stack-history-entry">
                  <span className="stack-history-name">{nameOf(stack)}</span>
                  <span className="stack-history-meta">
                    {pagesText(stack.pages)} ·{' '}
                    {stack.closedAt === null
                      ? 'open'
                      : `closed ${new Date(stack.closedAt).toLocaleString()}`}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {selected && (
          <div className="stack-history-detail">
            <div className="stack-history-title">
              {badgeOf(selected)}
              <h3>{nameOf(selected)}</h3>
              <button
                type="button"
                className="stack-history-restore"
                disabled={running}
                title={blocked}
                onClick={() => leaveBy(api.stacks.restore(selected.id))}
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
                  {shown.length} of {pagesText(all.length)} match
                </span>
              )}
            </div>
            <ul className="stack-pages" aria-label={`Pages of ${nameOf(selected)}`}>
              {shown?.map((page) => (
                <li key={`${selected.id} ${page.id}`}>
                  <button
                    type="button"
                    className="stack-page"
                    disabled={running}
                    title={blocked ?? `${page.title || bare(page.url)}\n${page.url}`}
                    onClick={() => leaveBy(api.stacks.restorePage(selected.id, page.id))}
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
