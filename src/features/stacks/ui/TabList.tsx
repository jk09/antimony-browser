import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { AgentState } from '../../agent/ipc'
import type { NavigationState } from '../../navigation/ipc'
import { SYSTEM_STACK, type StackRow, type StacksState, type StackSummary } from '../ipc'
import { OVERVIEW_SHORTCUT } from '../shared/keys'
import { LEAVE_MS, leavingOrder } from '../shared/leaving'
import { searchPages, urlPrefixLength } from '../shared/search'
import { Breadcrumbs } from './Breadcrumbs'
import {
  ariaShortcut,
  AudioButton,
  counted,
  Highlight,
  hint,
  LayoutIcon,
  labelOf,
  useLive,
  WindowIcon,
} from './parts'
import { KeyHint, Tree, type Leaving } from './PageTree'
import { StackBadge } from './StackBadge'
import { UndoClose } from './UndoClose'

const reducedMotion = () =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** The page on screen, over the tree and always in view; a click finds it in the tree. */
function CurrentPage({
  row,
  loading,
  stack,
  onFind,
  onClose,
}: {
  row: StackRow
  loading: boolean
  /** The stack in the list: its tab shows this page, so its sound is this page's. */
  stack: StackSummary | undefined
  onFind: () => void
  onClose: ((row: StackRow) => void) | undefined
}) {
  const label = row.title || row.url
  return (
    <div className="stack-current" role="group" aria-label="Current page">
      <button type="button" className="stack-current-title" title={row.url} onClick={onFind}>
        <span className="stack-row-title">{label}</span>
        {loading && <span className="stack-loading" aria-label="Loading" />}
      </button>
      {stack && <AudioButton stack={stack} label={label} />}
      <button
        type="button"
        className="stack-row-close"
        aria-label={`Close ${label}`}
        title={`Close page (${hint('close-page')})`}
        aria-keyshortcuts={ariaShortcut('close-page')}
        disabled={!onClose}
        onClick={() => onClose?.(row)}
      >
        ×
      </button>
    </div>
  )
}

/** The pages of the stack the search found; `selected` is what Enter opens. */
function Results({
  id,
  rows,
  hits,
  selected,
  query,
  activeId,
  onPick,
  onSelect,
}: {
  id: string
  rows: StackRow[]
  hits: number[]
  selected: number
  query: string
  activeId: number | null
  onPick: (row: StackRow) => void
  onSelect: (index: number) => void
}) {
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [selected])
  const count = `${hits.length} matching ${hits.length === 1 ? 'page' : 'pages'}`
  return (
    <div className="stack-results-wrap">
      <span className="visually-hidden" role="status">
        {count}
      </span>
      {hits.length === 0 ? (
        <p className="stack-results-empty">No matching pages</p>
      ) : (
        <ul ref={list} id={id} role="listbox" aria-label="Matching pages" className="stack-results">
          {hits.map((index, n) => {
            const row = rows[index]!
            return (
              <li
                key={row.id}
                id={`${id}-${row.id}`}
                role="option"
                aria-selected={n === selected}
                aria-current={row.id === activeId ? 'page' : undefined}
                className={`stack-result${n === selected ? ' selected' : ''}`}
                title={row.url}
                // Keep focus in the search box.
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => n !== selected && onSelect(n)}
                onClick={() => onPick(row)}
              >
                <span className="stack-row-title">
                  <Highlight text={row.title || row.url} query={query} />
                </span>
                {row.title && (
                  <span className="stack-row-url">
                    {row.url.slice(0, urlPrefixLength(row.url))}
                    <Highlight text={row.url.slice(urlPrefixLength(row.url))} query={query} />
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/**
 * The stacks panel's content: the current stack's name, which opens the overview of all stacks, and
 * the page on screen, and under it all its pages with guide lines from each page to the ones opened
 * from it. Clicking a page goes to it and leaves the tree as it is. `onReveal` shows the panel, before Ctrl/Cmd+E focuses something in it.
 * With `breadcrumbs` the same is one row over the page: the way to the page on screen, and the other
 * branches in lists that open under it.
 * In a window of its own (`ownWindow`) a stack has no others to switch to, only the way back.
 */
export function TabList({
  onReveal,
  ownWindow = false,
  breadcrumbs = false,
}: {
  onReveal?: () => void
  breadcrumbs?: boolean
  ownWindow?: boolean
}) {
  const api = window.antimony
  const stacks = useLive<StacksState>(api.stacks.state, api.stacks.onChanged)
  /** The assistant of this window. */
  const agent = useLive<AgentState>(api.agent.state, api.agent.onStateChanged)
  const [navigation, setNavigation] = useState<NavigationState | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const tree = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const resultsId = useId()
  const keysId = useId()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  // Set when the search closes: the active row takes focus once the tree is back.
  const refocusTree = useRef(false)
  const [leaving, setLeaving] = useState<Leaving | null>(null)
  useEffect(() => api.navigation.onStateChanged(setNavigation), [api])

  const running = agent !== null && agent.status !== 'idle'
  const current = stacks?.current ?? null
  const rows = useMemo(() => current?.rows ?? [], [current])
  /** The browser's own pages show: there's no web page to reload or add a page to. */
  const onSystem = current?.id === SYSTEM_STACK
  const activeId = current?.activeId ?? null
  const loading = !onSystem && (navigation?.loading ?? false)
  const report = (reason: unknown) => console.error(reason)

  const hits = useMemo(() => searchPages(current?.rows ?? [], query), [current, query])
  const searching = query.trim() !== ''
  const selectedHit = Math.min(selected, hits.length - 1)
  const focusActiveRow = () =>
    tree.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus()
  const startSearch = (text: string) => {
    setQuery(text)
    setSelected(0)
    search.current?.focus()
  }
  const endSearch = () => {
    setQuery('')
    setSelected(0)
    // With results shown the tree comes back on the next render; else it is there already.
    if (searching) refocusTree.current = true
    else focusActiveRow()
  }
  useEffect(() => {
    if (searching || !refocusTree.current) return
    refocusTree.current = false
    focusActiveRow()
  })
  const currentStackId = current?.id
  const allStacks = stacks?.stacks ?? []
  const summary = allStacks.find((stack) => stack.id === currentStackId)
  // The active page stays in view.
  useEffect(() => {
    tree.current
      ?.querySelector<HTMLElement>('[aria-current="page"]')
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [currentStackId, activeId, searching, leaving, breadcrumbs])
  const pick = (row: StackRow) => {
    if (row.id !== activeId) api.stacks.goToNode(row.id).catch(report)
  }

  const reload = () => {
    if (activeId !== null && !onSystem) api.navigation.reload().catch(report)
  }
  const newStack = () => {
    if (running || ownWindow) return
    api.stacks.create().catch(report)
  }
  const canOpenWindow = !running && !ownWindow && !onSystem && activeId !== null
  const openWindow = () => {
    if (canOpenWindow && current) api.stacks.openWindow(current.id).catch(report)
  }
  // Ctrl/Cmd+T: the home page as a new branch of the current stack (nothing without a home page);
  // an empty or missing stack, and the browser's own pages, are New stack's business.
  const newPage = () => {
    if (running) return
    if (activeId === null || onSystem) return newStack()
    api.stacks
      .home()
      .then((home) => (home === null ? undefined : api.navigation.go(home)))
      .catch(report)
  }
  // Main closes the pages at once; the tree shows them go one after another.
  const close = (nodeId: number) => {
    const starts = leavingOrder(rows, nodeId, activeId)
    setLeaving(
      current && starts.size > 1 && !searching && !reducedMotion()
        ? { current, summary, starts, whole: starts.size === rows.length }
        : null,
    )
    api.stacks.closeNode(nodeId).catch((reason: unknown) => {
      setLeaving(null)
      report(reason)
    })
  }
  useEffect(() => {
    if (!leaving) return
    const timer = setTimeout(
      () => setLeaving(null),
      Math.max(...leaving.starts.values()) + LEAVE_MS,
    )
    return () => clearTimeout(timer)
  }, [leaving])
  const undoClose = (closedId: number) => {
    setLeaving(null)
    api.stacks.undoClose(closedId).catch(report)
  }
  const closeRow = running ? undefined : (row: StackRow) => close(row.id)
  const closeActive = () => {
    if (!running && activeId !== null) close(activeId)
  }

  // Ctrl/Cmd+E: into the tree on the active page (the search box while searching), also from another
  // row; or back to the page when already there or elsewhere in the panel.
  const focusTree = () => {
    const focused = document.activeElement
    const onOtherRow =
      focused?.hasAttribute('data-tree-item') && focused.getAttribute('aria-current') !== 'page'
    if (panel.current?.contains(focused) && !onOtherRow) {
      void api.prompt.focusPage()
      return
    }
    onReveal?.()
    if (searching) search.current?.focus()
    else focusActiveRow()
  }

  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step !== undefined) {
      event.preventDefault()
      if (hits.length > 0) setSelected((selectedHit + step + hits.length) % hits.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const hit = hits[selectedHit]
      if (hit === undefined) return
      pick(rows[hit]!)
      endSearch()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      endSearch()
    }
  }

  // Alt+← and Alt+→ in the list; the breadcrumbs go to the crumb beside the current one themselves.
  const step = (direction: 'back' | 'forward') => {
    if (!breadcrumbs && !onSystem) api.navigation[direction]().catch(report)
  }

  // Ctrl/Cmd+R, +N, +T, +W and +E from main (caught in the page or the chrome UI) do what the
  // buttons do.
  const commands = useRef({ reload, newStack, newPage, openWindow, closeActive, focusTree, step })
  useEffect(() => {
    commands.current = { reload, newStack, newPage, openWindow, closeActive, focusTree, step }
  })
  useEffect(
    () =>
      api.stacks.onCommand((command) => {
        const run = commands.current
        if (command === 'reload') run.reload()
        else if (command === 'new') run.newStack()
        else if (command === 'new-page') run.newPage()
        else if (command === 'open-window') run.openWindow()
        else if (command === 'close-page') run.closeActive()
        else if (command === 'focus-tree') run.focusTree()
        else if (command === 'page-back') run.step('back')
        else if (command === 'page-forward') run.step('forward')
      }),
    [api],
  )
  /** Stacks out of sight that play sound (or are muted): their button is here, to silence them. */
  // Another stack than expected: the live tree at once.
  const departing =
    leaving && (leaving.whole || leaving.current.id === currentStackId) && !searching
      ? leaving
      : null
  /** What the tree and the button over it show; a closed stack until its last page is gone. */
  const shown = departing?.current ?? current
  const shownSummary = departing?.whole ? departing.summary : summary
  const shownActiveId = departing?.whole ? departing.current.activeId : activeId
  // A page just closed is no longer the current one, though its row is still on its way out.
  const currentRow = (departing?.whole ? departing.current.rows : rows).find(
    (row) => row.id === shownActiveId,
  )
  const sounding = ownWindow
    ? []
    : allStacks.filter((stack) => stack.audio !== null && stack !== summary)

  const title = (
    <>
      {shownSummary && (
        <StackBadge
          color={shownSummary.color}
          icon={shownSummary.icon}
          system={shownSummary.system}
        />
      )}
      <span className="stack-switcher-name">{shown ? labelOf(shown) : 'New tab'}</span>
    </>
  )

  return (
    <section className="tab-list" aria-label="Pages of the stack" ref={panel}>
      <div className="stack-toolbar">
        {ownWindow ? (
          <span className="stack-switcher own-window">{title}</span>
        ) : (
          <button
            type="button"
            className="stack-switcher"
            aria-haspopup="dialog"
            aria-keyshortcuts="Control+Tab"
            title={
              running
                ? 'Stop the assistant first to switch stacks'
                : `All stacks (${OVERVIEW_SHORTCUT})`
            }
            disabled={running}
            onClick={() => api.stacks.requestOverview().catch(report)}
          >
            {title}
            <span className="stack-switcher-count">{counted(allStacks.length, 'stack')}</span>
          </button>
        )}
        {sounding.map((stack) => (
          <AudioButton key={stack.id} stack={stack} label={labelOf(stack)} />
        ))}
        {ownWindow ? (
          <button
            type="button"
            className="stack-action"
            aria-label="Move to the main window"
            title={
              running
                ? 'Stop the assistant first to move the stack'
                : 'Move back to the main window'
            }
            disabled={running}
            onClick={() => api.stacks.toMainWindow().catch(report)}
          >
            <WindowIcon back />
          </button>
        ) : (
          <>
            <button
              type="button"
              className="stack-action"
              aria-label="Open in a new window"
              title={
                running
                  ? 'Stop the assistant first to move the stack'
                  : 'Open this stack in a new window'
              }
              disabled={!canOpenWindow}
              onClick={openWindow}
            >
              <WindowIcon />
            </button>
            <button
              type="button"
              className="stack-action"
              aria-label="New stack"
              title={
                running ? 'Stop the assistant first to open a stack' : `New stack (${hint('new')})`
              }
              aria-keyshortcuts={ariaShortcut('new')}
              disabled={running}
              onClick={newStack}
            >
              +
            </button>
          </>
        )}
      </div>
      <div className="stack-toolbar">
        {rows.length > 0 && (
          <input
            ref={search}
            className="stack-search"
            type="text"
            role="combobox"
            aria-label="Search page history in this stack"
            aria-autocomplete="list"
            aria-expanded={searching && hits.length > 0}
            aria-controls={searching && hits.length > 0 ? resultsId : undefined}
            aria-activedescendant={
              searching && hits[selectedHit] !== undefined
                ? `${resultsId}-${rows[hits[selectedHit]]!.id}`
                : undefined
            }
            placeholder="Search page history"
            title="Search this stack's pages by title or URL (or start typing in the tree)"
            spellCheck={false}
            autoComplete="off"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setSelected(0)
            }}
            onKeyDown={onSearchKey}
          />
        )}
        <button
          type="button"
          className="stack-action"
          aria-label="Reload page"
          title={`Reload page (${hint('reload')})`}
          aria-keyshortcuts={ariaShortcut('reload')}
          disabled={activeId === null || onSystem}
          onClick={reload}
        >
          ↻
        </button>
        <button
          type="button"
          className="stack-action"
          aria-label={breadcrumbs ? 'Show pages as a list' : 'Show pages as breadcrumbs'}
          title={
            breadcrumbs
              ? 'Show pages as a list at the left'
              : 'Show pages as breadcrumbs above the page'
          }
          onClick={() => api.stacks.setBreadcrumbs(!breadcrumbs).catch(report)}
        >
          <LayoutIcon breadcrumbs={!breadcrumbs} />
        </button>
      </div>
      {currentRow && !breadcrumbs && (
        <CurrentPage
          row={currentRow}
          loading={loading}
          stack={shownSummary}
          onFind={() => (searching ? endSearch() : focusActiveRow())}
          onClose={departing?.whole ? undefined : closeRow}
        />
      )}
      {rows.length === 0 && !departing && <p className="stack-note">No pages yet</p>}
      {rows.length > 0 && searching && (
        <Results
          id={resultsId}
          rows={rows}
          hits={hits}
          selected={selectedHit}
          query={query}
          activeId={activeId}
          onPick={(row) => {
            pick(row)
            endSearch()
          }}
          onSelect={setSelected}
        />
      )}
      {shown && shown.rows.length > 0 && breadcrumbs && (
        <Breadcrumbs
          // Another stack: another trail.
          key={shown.id}
          scroller={tree}
          hintId={keysId}
          rows={shown.rows}
          activeId={shownActiveId}
          leaving={departing}
          loading={loading}
          stack={shownSummary}
          onPick={pick}
          onClose={departing?.whole ? undefined : closeRow}
          onLeave={() => void api.prompt.focusPage()}
          onType={startSearch}
        />
      )}
      {shown && shown.rows.length > 0 && !breadcrumbs && !searching && (
        <div ref={tree} className="stack-scroll">
          <Tree
            // Another stack: another trail.
            key={shown.id}
            label="Navigation stack"
            hintId={keysId}
            rows={shown.rows}
            activeId={shownActiveId}
            leaving={departing}
            onPick={pick}
            onClose={closeRow}
            onLeave={() => void api.prompt.focusPage()}
            onType={startSearch}
          />
        </div>
      )}
      {shown && shown.rows.length > 0 && !searching && <KeyHint id={keysId} trail={breadcrumbs} />}
      <UndoClose closed={stacks?.closed} disabled={running} onUndo={undoClose} />
    </section>
  )
}
