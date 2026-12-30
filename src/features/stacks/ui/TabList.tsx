import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { AgentState } from '../../agent/ipc'
import type { NavigationState } from '../../navigation/ipc'
import { SYSTEM_STACK, type StackRow, type StacksState } from '../ipc'
import { OVERVIEW_SHORTCUT } from '../shared/keys'
import { LEAVE_MS, leavingOrder, leavingUnpinned } from '../shared/leaving'
import { Breadcrumbs } from './Breadcrumbs'
import {
  ariaShortcut,
  AudioButton,
  hint,
  LayoutIcon,
  labelOf,
  SearchIcon,
  useLive,
  WindowIcon,
} from './parts'
import { KeyHint, Tree, type Leaving } from './PageTree'
import { PageOverlay } from './PageOverlay'
import { SearchPopup } from './SearchPopup'
import { StackBadge } from './StackBadge'
import { UndoClose } from './UndoClose'

const reducedMotion = () =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The stacks panel's content: the current stack's name, which opens the overview of all stacks, and
 * its pages with guide lines from each page to the ones opened from it, the one on screen
 * highlighted. Clicking a page goes to it and leaves the tree as it is. `onReveal` shows the panel,
 * before Ctrl/Cmd+E focuses something in it.
 * With `breadcrumbs` the same is one row over the page: the way to the page on screen, and the other
 * branches in lists that open under it.
 * In a window of its own (`ownWindow`) a stack has no others to switch to, only the way back.
 */
export function TabList({
  onReveal,
  ownWindow = false,
  breadcrumbs = false,
  searchWidth = 0,
}: {
  onReveal?: () => void
  breadcrumbs?: boolean
  /** How wide the search popup is over the page: as wide as in the list. */
  searchWidth?: number
  ownWindow?: boolean
}) {
  const api = window.antimony
  const stacks = useLive<StacksState>(api.stacks.state, api.stacks.onChanged)
  /** The assistant of this window. */
  const agent = useLive<AgentState>(api.agent.state, api.agent.onStateChanged)
  const [navigation, setNavigation] = useState<NavigationState | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const tree = useRef<HTMLDivElement>(null)
  const glass = useRef<HTMLButtonElement>(null)
  const keysId = useId()
  /** The open search: what it starts with, how often it was asked for, and where from. */
  const [search, setSearch] = useState<{
    text: string
    asked: number
    inTree: boolean
  } | null>(null)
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

  const focusActiveRow = () =>
    tree.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus()
  /** Opens the search, or gives an open one the keyboard; `text` was typed in the tree. */
  const openSearch = (text?: string) => {
    if (rows.length === 0) return
    onReveal?.()
    // The search has the keyboard now, not a breadcrumb.
    const focused = document.activeElement
    if (breadcrumbs && focused instanceof HTMLElement && tree.current?.contains(focused)) {
      focused.blur()
    }
    setSearch((open) => ({
      // Typed while it was on its way.
      text: (open?.text ?? '') + (text ?? ''),
      asked: (open?.asked ?? 0) + 1,
      inTree: text !== undefined,
    }))
  }
  /** Closes the search and gives the keyboard back to where it came from. */
  const endSearch = () => {
    setSearch(null)
    if (search?.inTree) focusActiveRow()
    else void api.prompt.focusPage()
  }
  // Ctrl/Cmd+B hides the panel, and the search over the page with it.
  const leaveSearch = () => {
    if (search) endSearch()
  }
  const currentStackId = current?.id
  const allStacks = stacks?.stacks ?? []
  const summary = allStacks.find((stack) => stack.id === currentStackId)
  // The active page stays in view.
  useEffect(() => {
    tree.current
      ?.querySelector<HTMLElement>('[aria-current="page"]')
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [currentStackId, activeId, leaving, breadcrumbs])
  // Also when the list gets shorter: a smaller window, Undo or more lines of keys under it.
  const listed = !breadcrumbs && rows.length > 0
  useEffect(() => {
    const list = tree.current
    if (!listed || !list) return
    const observer = new ResizeObserver(() =>
      list.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: 'nearest' }),
    )
    observer.observe(list)
    return () => observer.disconnect()
  }, [listed])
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
  const leave = (starts: Map<number, number>, closed: Promise<void>) => {
    setLeaving(
      current && starts.size > 1 && !reducedMotion()
        ? { current, summary, starts, whole: starts.size === rows.length }
        : null,
    )
    closed.catch((reason: unknown) => {
      setLeaving(null)
      report(reason)
    })
  }
  const close = (nodeId: number) =>
    leave(leavingOrder(rows, nodeId, activeId), api.stacks.closeNode(nodeId))
  /** How many pages would close; none without a pinned page, or they would all go. */
  const unpinned =
    !onSystem && rows.some((row) => row.pinned) ? rows.filter((row) => !row.pinned).length : 0
  const closeUnpinned = () => {
    if (!running && unpinned > 0) leave(leavingUnpinned(rows), api.stacks.closeUnpinned())
  }
  const pin = onSystem
    ? undefined
    : (row: StackRow) => void api.stacks.setPinned(row.id, !row.pinned).catch(report)
  const pinActive = () => {
    const active = rows.find((row) => row.id === activeId)
    if (active) pin?.(active)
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

  // Ctrl/Cmd+E: into the tree on the active page, also from another row; or back to the page when already there or elsewhere in the panel.
  const focusTree = () => {
    const focused = document.activeElement
    const onOtherRow =
      focused?.hasAttribute('data-tree-item') && focused.getAttribute('aria-current') !== 'page'
    if (panel.current?.contains(focused) && !onOtherRow) {
      void api.prompt.focusPage()
      return
    }
    onReveal?.()
    focusActiveRow()
  }

  // Alt+← and Alt+→ in the list; the breadcrumbs go to the crumb beside the current one themselves.
  const step = (direction: 'back' | 'forward') => {
    if (!breadcrumbs && !onSystem) api.navigation[direction]().catch(report)
  }

  // Ctrl/Cmd+R, +N, +T, +W and +E from main (caught in the page or the chrome UI) do what the
  // buttons do.
  const commands = useRef({
    reload,
    newStack,
    newPage,
    openWindow,
    closeActive,
    pinActive,
    closeUnpinned,
    focusTree,
    openSearch,
    leaveSearch,
    step,
  })
  useEffect(() => {
    commands.current = {
      reload,
      newStack,
      newPage,
      openWindow,
      closeActive,
      pinActive,
      closeUnpinned,
      focusTree,
      openSearch,
      leaveSearch,
      step,
    }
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
        else if (command === 'pin-page') run.pinActive()
        else if (command === 'close-unpinned') run.closeUnpinned()
        else if (command === 'focus-tree') run.focusTree()
        else if (command === 'search') run.openSearch()
        else if (command === 'toggle-panel') run.leaveSearch()
        else if (command === 'page-back') run.step('back')
        else if (command === 'page-forward') run.step('forward')
      }),
    [api],
  )
  /** Stacks out of sight that play sound (or are muted): their button is here, to silence them. */
  // Another stack than expected: the live tree at once.
  const departing =
    leaving && (leaving.whole || leaving.current.id === currentStackId) ? leaving : null
  /** What the tree and the button over it show; a closed stack until its last page is gone. */
  const shown = departing?.current ?? current
  const shownSummary = departing?.whole ? departing.summary : summary
  const shownActiveId = departing?.whole ? departing.current.activeId : activeId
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

  const searchPopup = search && rows.length > 0 && (
    <SearchPopup
      text={search.text}
      asked={search.asked}
      rows={rows}
      activeId={activeId}
      onPick={(row) => {
        pick(row)
        endSearch()
      }}
      onClose={endSearch}
      onDismiss={() => setSearch(null)}
    />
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
        <button
          ref={glass}
          type="button"
          className="stack-action stack-search-button"
          aria-label="Search page history"
          title={`Search page history (${hint('search')})`}
          aria-keyshortcuts={ariaShortcut('search')}
          aria-haspopup="dialog"
          aria-expanded={search !== null}
          disabled={rows.length === 0}
          onClick={() => (search ? endSearch() : openSearch())}
        >
          <SearchIcon />
        </button>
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
      {!breadcrumbs && searchPopup}
      {searchPopup && breadcrumbs && (
        // The page would cover it, or it would push the page down.
        <PageOverlay opener={glass} width={searchWidth}>
          {searchPopup}
        </PageOverlay>
      )}
      {rows.length === 0 && !departing && <p className="stack-note">No pages yet</p>}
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
          onPin={pin}
          onClose={departing?.whole ? undefined : closeRow}
          onLeave={() => void api.prompt.focusPage()}
          onType={openSearch}
        />
      )}
      {shown && shown.rows.length > 0 && !breadcrumbs && (
        <div ref={tree} className="stack-scroll">
          <Tree
            // Another stack: another trail.
            key={shown.id}
            label="Navigation stack"
            hintId={keysId}
            rows={shown.rows}
            activeId={shownActiveId}
            leaving={departing}
            loading={loading}
            stack={shownSummary}
            onPick={pick}
            onPin={pin}
            onClose={closeRow}
            onLeave={() => void api.prompt.focusPage()}
            onType={openSearch}
          />
        </div>
      )}
      {shown && shown.rows.length > 0 && <KeyHint id={keysId} trail={breadcrumbs} />}
      {unpinned > 0 && (
        <button
          type="button"
          className="stack-close-unpinned"
          title={
            running
              ? 'Stop the assistant first to close pages'
              : 'Close every page of this stack that isn’t pinned'
          }
          disabled={running}
          onClick={closeUnpinned}
        >
          Close {unpinned} unpinned
        </button>
      )}
      <UndoClose closed={stacks?.closed} disabled={running} onUndo={undoClose} />
    </section>
  )
}
