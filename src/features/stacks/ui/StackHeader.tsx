import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import type { AgentResult, AgentState } from '../../agent/ipc'
import type { NavigationState } from '../../navigation/ipc'
import type {
  StackCommand,
  StackPageRow,
  StackPages,
  StackRow,
  StacksState,
  StackSummary,
} from '../ipc'
import { shortcutLabel } from '../shared/keys'
import { collapse, slug, uniqueName, type CollapsedItem } from '../shared/tree'
import { matchRanges, queryWords, searchPages, urlPrefixLength } from '../shared/search'

export const MAX_ROWS = 8
export const MAX_HEIGHT_SHARE = 0.35
export const ROW_HEIGHT = 22
/** Pages of all stacks the stack list's search shows at most. */
export const MAX_PAGE_HITS = 50
/** How long a mouse click on a stack waits for a second click (rename) before switching. */
export const RENAME_CLICK_MS = 250
const INDENT_PX = 12
const MAX_INDENT_DEPTH = 8

/** Lines the tree may use in a window `height` px high: ≤ 8 and ≤ 35 % of it, at least 4. */
export const maxRowsFor = (height: number) =>
  Math.max(4, Math.min(MAX_ROWS, Math.floor((height * MAX_HEIGHT_SHARE) / ROW_HEIGHT)))

function useLive<T>(load: () => Promise<T>, subscribe: (fn: (value: T) => void) => () => void) {
  const [value, setValue] = useState<T | null>(null)
  useEffect(() => {
    let live = true
    load()
      .then((initial) => live && setValue((current) => current ?? initial))
      .catch((reason: unknown) => console.error(reason))
    const unsubscribe = subscribe(setValue)
    return () => {
      live = false
      unsubscribe()
    }
    // load and subscribe are stable bridge functions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return value
}

function useWindowHeight() {
  const [height, setHeight] = useState(window.innerHeight)
  useEffect(() => {
    const update = () => setHeight(window.innerHeight)
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  return height
}

const platform = () => (/Mac/.test(navigator.userAgent) ? 'darwin' : 'other')
/** `Ctrl+R` (`Cmd+R` on macOS) as a hint, and `Control+R` (`Meta+R`) for aria-keyshortcuts. */
const hint = (command: StackCommand) => shortcutLabel(command, platform())
const ariaShortcut = (command: StackCommand) =>
  hint(command).replace(/^Cmd/, 'Meta').replace(/^Ctrl/, 'Control')

/** A Ctrl+Tab cycle: stack ids, most recently used first, and the highlighted index. */
interface Cycle {
  order: string[]
  index: number
}

/** Moves focus between the tree's rows and ellipsis buttons with ↑ ↓ Home End. */
function moveFocus(event: KeyboardEvent<HTMLElement>) {
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-tree-item]'))
  const at = items.indexOf(document.activeElement as HTMLElement)
  const next = {
    ArrowDown: Math.min(items.length - 1, at + 1),
    ArrowUp: Math.max(0, at - 1),
    Home: 0,
    End: items.length - 1,
  }[event.key]
  if (next === undefined || items.length === 0) return
  event.preventDefault()
  items[next]?.focus()
}

function Row({
  row,
  active,
  loading,
  onPick,
  onClose,
}: {
  row: StackRow
  active: boolean
  loading: boolean
  onPick: (row: StackRow) => void
  /** Undefined when the row can't be closed. */
  onClose: ((row: StackRow) => void) | undefined
}) {
  const label = row.title || row.url
  return (
    <li
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={active}
      aria-current={active ? 'page' : undefined}
      className={`stack-row${active ? ' active' : ''}`}
      style={{ paddingLeft: Math.min(row.depth, MAX_INDENT_DEPTH) * INDENT_PX }}
      title={row.url}
      tabIndex={active ? 0 : -1}
      data-tree-item=""
      data-row-id={row.id}
      onClick={() => onPick(row)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onPick(row)
        } else if (event.key === 'Delete' && onClose) {
          event.preventDefault()
          onClose(row)
        }
      }}
    >
      {row.depth > 0 && (
        <span className="stack-connector" aria-hidden="true">
          {row.last ? '└' : '├'}
        </span>
      )}
      <span className="stack-row-text">
        <span className="stack-row-title">
          {label}
          {active && loading && <span className="stack-loading" aria-label="Loading" />}
        </span>
        {active && row.title && <span className="stack-row-url">{row.url}</span>}
      </span>
      <button
        type="button"
        className="stack-row-close"
        aria-label={`Close ${label}`}
        title={active ? `Close page (${hint('close-page')})` : 'Close page'}
        aria-keyshortcuts={active ? ariaShortcut('close-page') : undefined}
        tabIndex={active ? 0 : -1}
        disabled={!onClose}
        onClick={(event) => {
          event.stopPropagation()
          onClose?.(row)
        }}
      >
        ×
      </button>
    </li>
  )
}

/** A speaker, struck through while muted. */
function SpeakerIcon({ muted }: { muted: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
      <path d="M2 6h3l4-3v10l-4-3H2z" fill="currentColor" />
      {muted ? (
        <path d="M11 6l4 4m0-4l-4 4" stroke="currentColor" strokeWidth="1.5" fill="none" />
      ) : (
        <path
          d="M11 5.5a3.5 3.5 0 0 1 0 5M12.5 3.5a6 6 0 0 1 0 9"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          fill="none"
        />
      )}
    </svg>
  )
}

/** The stack's sound indicator: nothing while it's silent, else a button that toggles mute. */
function AudioButton({ stack, label }: { stack: StackSummary; label: string }) {
  if (stack.audio === null) return null
  const muted = stack.audio === 'muted'
  const action = muted ? 'Unmute' : 'Mute'
  return (
    <button
      type="button"
      className={`stack-audio${muted ? ' muted' : ''}`}
      aria-label={`${action} ${label}`}
      aria-pressed={muted}
      title={muted ? 'Tab muted – click to unmute' : 'Playing sound – click to mute'}
      onClick={(event) => {
        event.stopPropagation()
        window.antimony.stacks
          .setMuted(stack.id, !muted)
          .catch((reason: unknown) => console.error(reason))
      }}
    >
      <SpeakerIcon muted={muted} />
    </button>
  )
}

/**
 * Keys in a tree that leave it: Escape returns to the page (`onLeave`), and a printable character
 * (no Ctrl/Cmd/Alt; Space still opens the row) starts a search with it (`onType`).
 */
function treeKeys(onLeave: (() => void) | undefined, onType: ((text: string) => void) | undefined) {
  return (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement
    if (!target.hasAttribute('data-tree-item') || event.nativeEvent.isComposing) return
    const consume = () => {
      event.preventDefault()
      event.stopPropagation()
    }
    if (event.key === 'Escape' && onLeave) {
      consume()
      onLeave()
    } else if (
      onType &&
      event.key.length === 1 &&
      event.key !== ' ' &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      consume()
      onType(event.key)
    }
  }
}

/** Rows, or the collapsed form of them (root, ellipses, the rows around the active one). */
function Tree({
  label,
  rows,
  activeId,
  loading,
  items,
  onPick,
  onClose,
  onMore,
  onLeave,
  onType,
}: {
  label: string
  rows: StackRow[]
  activeId: number | null
  loading: boolean
  items: CollapsedItem[]
  onPick: (row: StackRow) => void
  onClose: ((row: StackRow) => void) | undefined
  onMore?: (button: HTMLButtonElement) => void
  /** Escape in the tree (the full stack closes itself instead). */
  onLeave?: () => void
  /** A character typed in the tree: search with it. */
  onType?: (text: string) => void
}) {
  return (
    <ul
      role="tree"
      aria-label={label}
      className="stack-tree"
      onKeyDownCapture={treeKeys(onLeave, onType)}
      onKeyDown={moveFocus}
    >
      {items.map((item): ReactNode => {
        if (item.kind === 'row') {
          const row = rows[item.index]!
          return (
            <Row
              key={row.id}
              row={row}
              active={row.id === activeId}
              loading={loading}
              onPick={onPick}
              onClose={onClose}
            />
          )
        }
        const hidden = item.to - item.from + 1
        return (
          <li role="none" key={`more-${item.from}`} className="stack-more-item">
            <button
              type="button"
              className="stack-more"
              data-tree-item=""
              tabIndex={-1}
              aria-label={`Show ${hidden} more pages`}
              onClick={(event) => onMore?.(event.currentTarget)}
            >
              ⋯ {hidden} more
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** `text` with the query's words marked. */
function Highlight({ text, query }: { text: string; query: string }) {
  const parts: ReactNode[] = []
  let at = 0
  for (const [start, end] of matchRanges(text, query)) {
    if (start > at) parts.push(text.slice(at, start))
    parts.push(
      <mark key={start} className="stack-match">
        {text.slice(start, end)}
      </mark>,
    )
    at = end
  }
  parts.push(text.slice(at))
  return <>{parts}</>
}

/** The pages of the stack the search found; `selected` is what Enter opens. */
function Results({
  id,
  rows,
  hits,
  selected,
  query,
  activeId,
  maxHeight,
  onPick,
  onSelect,
}: {
  id: string
  rows: StackRow[]
  hits: number[]
  selected: number
  query: string
  activeId: number | null
  maxHeight: number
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
        <ul
          ref={list}
          id={id}
          role="listbox"
          aria-label="Matching pages"
          className="stack-results"
          style={{ maxHeight }}
        >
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
 * A result page's state by its name: a spinner while its run is active, a dot once it is ready and
 * not yet shown, a cross when it failed. Nothing for other stacks or a shown result.
 */
export function ResultMark({ result }: { result: AgentResult | undefined }) {
  if (!result) return null
  if (result.status === 'running') {
    return <span className="result-mark running" role="img" aria-label="Working" title="Working…" />
  }
  if (result.seen) return null
  return result.status === 'error' ? (
    <span className="result-mark error" role="img" aria-label="Failed" title="Failed" />
  ) : (
    <span className="result-mark ready" role="img" aria-label="Ready" title="Result ready" />
  )
}

/**
 * The assistant panel's header for the current tab: the stack switcher and the navigation tree.
 * Clicking a row goes to that page and leaves the tree as it is; a tree taller than the space
 * the header may take collapses its middle into ellipses that open the full stack.
 */
export function StackHeader() {
  const api = window.antimony
  const stacks = useLive<StacksState>(api.stacks.state, api.stacks.onChanged)
  const agent = useLive<AgentState>(api.agent.state, api.agent.onStateChanged)
  const [navigation, setNavigation] = useState<NavigationState | null>(null)
  const [listOpen, setListOpen] = useState(false)
  const [overlayOpen, setOverlayOpen] = useState(false)
  const opener = useRef<HTMLButtonElement | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const tree = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const resultsId = useId()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  // Set when the search closes: the active row takes focus once the tree is back.
  const refocusTree = useRef(false)
  const overlay = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const switcher = useRef<HTMLButtonElement>(null)
  const listSearch = useRef<HTMLInputElement>(null)
  const listId = useId()
  const [listQuery, setListQuery] = useState('')
  const [listSelected, setListSelected] = useState(0)
  /** The stack being dragged in the list and the gap it would drop into (0 = above the first). */
  const [drag, setDrag] = useState<{ id: string; gap: number | null } | null>(null)
  /** The stack whose name is being edited in the list, and the text typed so far. */
  const [renaming, setRenaming] = useState<{ id: string; text: string } | null>(null)
  /** A mouse click's switch waits briefly, so a double-click can rename instead. */
  const pendingSwitch = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** A stack moved with Alt+↑/↓: its row's button takes focus again once the list re-renders. */
  const refocusStack = useRef<string | null>(null)
  const [allPages, setAllPages] = useState<StackPages[]>([])
  const height = useWindowHeight()

  useEffect(() => api.navigation.onStateChanged(setNavigation), [api])

  // Stacks stay usable while the assistant runs: a run acts on the tab it was typed on.
  const resultOf = (id: number | undefined) =>
    id === undefined ? undefined : agent?.results.find((result) => result.id === id)
  const current = stacks?.current ?? null
  const rows = current?.rows ?? []
  const activeId = current?.activeId ?? null
  const activeIndex = rows.findIndex((row) => row.id === activeId)
  const loading = navigation?.loading ?? false
  const report = (reason: unknown) => console.error(reason)

  const hits = useMemo(() => searchPages(current?.rows ?? [], query), [current, query])
  const searching = query.trim() !== ''
  const selectedHit = Math.min(selected, hits.length - 1)
  const focusActiveRow = () =>
    tree.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus()
  const startSearch = (text: string) => {
    setOverlayOpen(false)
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
  const closeOverlay = () => {
    setOverlayOpen(false)
    opener.current?.focus()
  }

  // The overlay and the stack list close on a click outside them.
  useEffect(() => {
    if (!overlayOpen && !listOpen) return
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (overlayOpen && !overlay.current?.contains(target)) setOverlayOpen(false)
      if (listOpen && !list.current?.contains(target)) setListOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [overlayOpen, listOpen])

  // The full stack opens scrolled to the active row, with focus on it.
  useEffect(() => {
    if (!overlayOpen) return
    const row = overlay.current?.querySelector<HTMLElement>('[aria-current="page"]')
    row?.scrollIntoView?.({ block: 'center' })
    row?.focus()
  }, [overlayOpen])

  const pick = (row: StackRow) => {
    setOverlayOpen(false)
    if (row.id !== activeId) api.stacks.goToNode(row.id).catch(report)
  }

  const name = current?.name || (current && rows.length > 0 ? rows[0]!.title || 'Untitled' : '')
  const currentSummary = stacks?.stacks.find((stack) => stack.id === current?.id)

  const reload = () => {
    if (activeId !== null) api.navigation.reload().catch(report)
  }
  const newStack = () => {
    setListOpen(false)
    api.stacks.create().catch(report)
  }
  // Ctrl/Cmd+T: the home page as a new branch of the current stack (nothing without a home page);
  // an empty or missing stack is New stack's business.
  const newPage = () => {
    setListOpen(false)
    if (activeId === null) return newStack()
    api.stacks
      .home()
      .then((home) => (home === null ? undefined : api.navigation.go(home)))
      .catch(report)
  }
  const closeRow = (row: StackRow) => {
    setOverlayOpen(false)
    api.stacks.closeNode(row.id).catch(report)
  }
  const closeActive = () => {
    if (activeId !== null) api.stacks.closeNode(activeId).catch(report)
  }

  // Ctrl+[Shift+]Tab: the stacks as they were when the cycle started (most recent first) and the
  // highlighted one; releasing Ctrl switches to it. The ref is what the handlers read.
  const cycleRef = useRef<Cycle | null>(null)
  const [cycle, setCycleState] = useState<Cycle | null>(null)
  const setCycle = (next: Cycle | null) => {
    cycleRef.current = next
    setCycleState(next)
    setListOpen(next !== null)
  }
  const cycleStep = (step: 1 | -1) => {
    const open = cycleRef.current
    if (open) {
      const count = open.order.length
      setCycle({ ...open, index: (open.index + step + count) % count })
      return
    }
    const order = stacks?.recent ?? []
    if (order.length < 2) return
    setCycle({ order, index: step === 1 ? 1 : order.length - 1 })
  }
  const cycleEnd = (switchTo: boolean) => {
    const open = cycleRef.current
    if (!open) return
    setCycle(null)
    const target = open.order[open.index]!
    const known = stacks?.stacks.some((stack) => stack.id === target)
    if (switchTo && known && target !== current?.id) api.stacks.switch(target).catch(report)
  }

  // Ctrl/Cmd+E: into the tree on the active page (the search box while searching), or back to the
  // page when already in the panel.
  const focusTree = () => {
    if (panel.current?.contains(document.activeElement)) void api.prompt.focusPage()
    else if (searching) search.current?.focus()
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

  // Ctrl/Cmd+R, +N, +T, +W, +E and Ctrl+Tab from main (caught in the page or the chrome UI) do what the
  // buttons and the stack list do.
  const commands = useRef({
    reload,
    newStack,
    newPage,
    closeActive,
    focusTree,
    cycleStep,
    cycleEnd,
  })
  useEffect(() => {
    commands.current = { reload, newStack, newPage, closeActive, focusTree, cycleStep, cycleEnd }
  })
  useEffect(
    () =>
      api.stacks.onCommand((command) => {
        const run = commands.current
        if (command === 'reload') run.reload()
        else if (command === 'new') run.newStack()
        else if (command === 'new-page') run.newPage()
        else if (command === 'close-page') run.closeActive()
        else if (command === 'focus-tree') run.focusTree()
        else if (command === 'cycle-next') run.cycleStep(1)
        else if (command === 'cycle-previous') run.cycleStep(-1)
        else run.cycleEnd(command === 'cycle-end')
      }),
    [api],
  )
  const target = cycle ? cycle.order[cycle.index] : undefined

  // The stack list's search: stacks whose name or root title has every word, then pages of any
  // stack (title or URL). Opened by click it takes focus; opened by Ctrl+Tab focus stays put.
  const listWords = queryWords(listQuery)
  const allStacks = stacks?.stacks ?? []
  const shownStacks =
    listWords.length === 0 || cycle
      ? allStacks
      : allStacks.filter((stack) => {
          const text = `@${stack.name}\n${stack.rootTitle}`.toLowerCase()
          return listWords.every((word) => text.includes(word))
        })
  const pageHits = useMemo(() => {
    const hits: { stack: StackPages; row: StackPageRow }[] = []
    if (listQuery.trim() === '' || cycle) return hits
    for (const stack of allPages) {
      for (const index of searchPages(stack.rows, listQuery)) {
        if (hits.length === MAX_PAGE_HITS) return hits
        hits.push({ stack, row: stack.rows[index]! })
      }
    }
    return hits
  }, [allPages, listQuery, cycle])
  const listCount = shownStacks.length + pageHits.length
  const listIndex = listCount === 0 ? -1 : Math.min(listSelected, listCount - 1)
  const listOptionId = (index: number) => `${listId}-${index}`
  const openList = () => {
    setListQuery('')
    setListSelected(0)
    setListOpen(true)
    api.stacks.pages().then(setAllPages).catch(report)
  }
  const closeList = () => {
    setListOpen(false)
    switcher.current?.focus()
  }
  // Reordering (drag-and-drop, Alt+↑/↓) works on the whole list: not while it is filtered or
  // while Ctrl+Tab highlights a stack. It stays on while the assistant runs: moving loses nothing.
  const canReorder = listWords.length === 0 && !cycle
  /** Moves a stack from position `from` to the gap `gap` of the shown order (as main will). */
  const moveStack = (id: string, from: number, gap: number) => {
    const to = gap > from ? gap - 1 : gap
    if (to !== from) api.stacks.move(id, to).catch(report)
  }
  const onRowDragOver = (event: DragEvent<HTMLLIElement>, n: number) => {
    if (!drag) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const rect = event.currentTarget.getBoundingClientRect()
    const gap = event.clientY < rect.top + rect.height / 2 ? n : n + 1
    if (gap !== drag.gap) setDrag({ ...drag, gap })
  }
  const onRowDrop = (event: DragEvent<HTMLLIElement>) => {
    event.preventDefault()
    if (drag && drag.gap !== null) {
      const from = allStacks.findIndex((stack) => stack.id === drag.id)
      if (from >= 0) moveStack(drag.id, from, drag.gap)
    }
    setDrag(null)
  }
  const onRowKey = (event: KeyboardEvent<HTMLButtonElement>, stack: StackSummary, n: number) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key]
    if (!canReorder || !event.altKey || step === undefined) return
    event.preventDefault()
    const to = n + step
    if (to < 0 || to >= allStacks.length) return
    refocusStack.current = stack.id
    api.stacks.move(stack.id, to).catch(report)
  }
  useEffect(() => {
    const id = refocusStack.current
    if (id === null) return
    const button = list.current?.querySelector<HTMLElement>(
      `[data-stack-id="${CSS.escape(id)}"] .stack-list-item`,
    )
    if (!button) return
    refocusStack.current = null
    button.focus()
  })

  const switchStack = (stack: StackSummary) => {
    setListOpen(false)
    api.stacks.switch(stack.id).catch(report)
  }
  const cancelPendingSwitch = () => {
    if (pendingSwitch.current !== null) clearTimeout(pendingSwitch.current)
    pendingSwitch.current = null
  }
  useEffect(() => cancelPendingSwitch, [])
  // A click from the keyboard (detail 0) switches at once; a mouse click waits for a second one.
  const onRowClick = (event: ReactMouseEvent, stack: StackSummary) => {
    cancelPendingSwitch()
    if (event.detail === 0 || !canRename) return switchStack(stack)
    if (event.detail === 1) {
      pendingSwitch.current = setTimeout(() => {
        pendingSwitch.current = null
        switchStack(stack)
      }, RENAME_CLICK_MS)
    }
  }
  // Renaming (double-click or F2): not during Ctrl+Tab.
  const canRename = !cycle
  const startRename = (stack: StackSummary) => {
    cancelPendingSwitch()
    if (canRename) setRenaming({ id: stack.id, text: stack.name })
  }
  const endRename = (save: boolean) => {
    const edit = renaming
    if (!edit) return
    setRenaming(null)
    refocusStack.current = edit.id
    if (save && slug(edit.text)) api.stacks.rename(edit.id, edit.text).catch(report)
  }
  /** The @name the typed text would give: slugged, -2… when another stack has it. */
  const renamePreview = (edit: { id: string; text: string }) => {
    const asked = slug(edit.text)
    const others = new Set(allStacks.filter((s) => s.id !== edit.id).map((s) => s.name))
    return asked ? uniqueName(asked, others) : ''
  }
  const openStackPage = (stackId: string, row: StackPageRow) => {
    setListOpen(false)
    api.stacks.openPage(stackId, row.id).catch(report)
  }
  const onListSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step !== undefined) {
      event.preventDefault()
      if (listCount > 0) setListSelected((listIndex + step + listCount) % listCount)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (listIndex < 0) return
      if (listIndex < shownStacks.length) switchStack(shownStacks[listIndex]!)
      else {
        const hit = pageHits[listIndex - shownStacks.length]!
        openStackPage(hit.stack.id, hit.row)
      }
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (listQuery !== '') {
        setListQuery('')
        setListSelected(0)
      } else closeList()
    }
  }

  // The stack list opened by click or key takes focus in its search box (not during Ctrl+Tab).
  useEffect(() => {
    if (listOpen && !cycleRef.current) listSearch.current?.focus()
  }, [listOpen])
  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>('.stack-list .selected')
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [listIndex])

  return (
    <div className="stack-header" ref={panel}>
      <div className="stack-switcher" ref={list}>
        <button
          ref={switcher}
          type="button"
          className="stack-name"
          aria-haspopup="dialog"
          aria-expanded={listOpen}
          title={`All stacks (${allStacks.length}): click to switch or search (Ctrl+Tab)`}
          aria-keyshortcuts="Control+Tab"
          onClick={() => (listOpen ? setListOpen(false) : openList())}
        >
          <span className="stack-name-text">{name ? `@${name}` : 'New tab'}</span>
          <ResultMark result={resultOf(current?.result)} />
          <span className="stack-count">
            {allStacks.length}
            <span className="visually-hidden">
              {` ${allStacks.length === 1 ? 'stack' : 'stacks'}`}
            </span>
          </span>
          <span className="stack-chevron" aria-hidden="true">
            ▾
          </span>
        </button>
        {currentSummary && (
          <AudioButton stack={currentSummary} label={name ? `@${name}` : 'New tab'} />
        )}
        {rows.length > 0 && (
          <input
            ref={search}
            className="stack-search"
            type="text"
            role="combobox"
            aria-label="Search pages in this stack"
            aria-autocomplete="list"
            aria-expanded={searching && hits.length > 0}
            aria-controls={searching && hits.length > 0 ? resultsId : undefined}
            aria-activedescendant={
              searching && hits[selectedHit] !== undefined
                ? `${resultsId}-${rows[hits[selectedHit]]!.id}`
                : undefined
            }
            placeholder="Search pages"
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
        <span className="stack-actions">
          <button
            type="button"
            className="stack-action"
            aria-label="Reload page"
            title={`Reload page (${hint('reload')})`}
            aria-keyshortcuts={ariaShortcut('reload')}
            disabled={activeId === null}
            onClick={reload}
          >
            ↻
          </button>
          <button
            type="button"
            className="stack-action"
            aria-label="New stack"
            title={`New stack (${hint('new')})`}
            aria-keyshortcuts={ariaShortcut('new')}
            onClick={newStack}
          >
            +
          </button>
        </span>
        {listOpen && (
          <div
            className="stack-list"
            role="dialog"
            aria-label="Stacks"
            onKeyDown={(event) => {
              if (event.key === 'Escape') closeList()
            }}
          >
            <input
              ref={listSearch}
              className="stack-list-search"
              type="text"
              role="combobox"
              aria-label="Search stacks and pages"
              aria-autocomplete="list"
              aria-expanded={listCount > 0}
              aria-controls={`${listId}-options`}
              aria-activedescendant={
                listWords.length > 0 && listIndex >= 0 ? listOptionId(listIndex) : undefined
              }
              placeholder="Search stacks and pages"
              spellCheck={false}
              autoComplete="off"
              value={listQuery}
              onChange={(event) => {
                setListQuery(event.target.value)
                setListSelected(0)
              }}
              onKeyDown={onListSearchKey}
            />
            <span className="visually-hidden" role="status">
              {listWords.length > 0 &&
                `${shownStacks.length} ${shownStacks.length === 1 ? 'stack' : 'stacks'}, ${pageHits.length} ${pageHits.length === 1 ? 'page' : 'pages'}`}
            </span>
            {listWords.length > 0 && listCount === 0 && (
              <p className="stack-list-note">No matching stacks or pages</p>
            )}
            <ul id={`${listId}-options`}>
              {shownStacks.map((stack, n) => (
                <li
                  key={stack.id}
                  id={listOptionId(n)}
                  data-stack-id={stack.id}
                  draggable={canReorder}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'move'
                    event.dataTransfer.setData('text/plain', stack.name ? `@${stack.name}` : '')
                    setDrag({ id: stack.id, gap: null })
                  }}
                  onDragOver={(event) => onRowDragOver(event, n)}
                  onDrop={onRowDrop}
                  onDragEnd={() => setDrag(null)}
                  className={
                    [
                      stack.id === current?.id && 'current',
                      stack.id === target && 'target',
                      listWords.length > 0 && n === listIndex && 'selected',
                      drag?.id === stack.id && 'dragging',
                      drag?.gap === n && 'drop-before',
                      drag?.gap === n + 1 && n === shownStacks.length - 1 && 'drop-after',
                    ]
                      .filter(Boolean)
                      .join(' ') || undefined
                  }
                  aria-selected={
                    target !== undefined
                      ? stack.id === target
                      : listWords.length > 0
                        ? n === listIndex
                        : undefined
                  }
                  onMouseMove={() => listWords.length > 0 && n !== listIndex && setListSelected(n)}
                >
                  {renaming?.id === stack.id ? (
                    <span className="stack-list-item stack-rename">
                      <input
                        className="stack-rename-input"
                        aria-label={`New name for ${stack.name ? `@${stack.name}` : 'New tab'}`}
                        aria-describedby={`${listId}-rename-note`}
                        value={renaming.text}
                        spellCheck={false}
                        autoComplete="off"
                        // Takes focus with the name selected, ready to be typed over.
                        ref={(input) => {
                          if (input && document.activeElement !== input) {
                            input.focus()
                            input.select()
                          }
                        }}
                        onChange={(event) => setRenaming({ ...renaming, text: event.target.value })}
                        onKeyDown={(event) => {
                          event.stopPropagation()
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            endRename(true)
                          } else if (event.key === 'Escape') {
                            event.preventDefault()
                            endRename(false)
                          }
                        }}
                        onBlur={() => endRename(false)}
                      />
                      <span id={`${listId}-rename-note`} className="stack-list-detail">
                        {renamePreview(renaming)
                          ? `Enter: @${renamePreview(renaming)} · Escape: cancel`
                          : 'Use letters or digits · Escape: cancel'}
                      </span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="stack-list-item"
                      aria-current={stack.id === current?.id ? 'true' : undefined}
                      title={
                        [
                          canRename && 'Double-click or F2 to rename',
                          canReorder && 'drag or Alt+↑/↓ to reorder',
                        ]
                          .filter(Boolean)
                          .join('; ') || undefined
                      }
                      aria-keyshortcuts={
                        [canRename && 'F2', canReorder && 'Alt+ArrowUp Alt+ArrowDown']
                          .filter(Boolean)
                          .join(' ') || undefined
                      }
                      onClick={(event) => onRowClick(event, stack)}
                      onDoubleClick={() => startRename(stack)}
                      onKeyDown={(event) => {
                        if (event.key === 'F2') {
                          event.preventDefault()
                          startRename(stack)
                        } else onRowKey(event, stack, n)
                      }}
                    >
                      <span className="stack-list-name">
                        <Highlight
                          text={stack.name ? `@${stack.name}` : 'New tab'}
                          query={listQuery}
                        />
                        <ResultMark result={resultOf(stack.result)} />
                      </span>
                      <span className="stack-list-detail">
                        <Highlight text={stack.rootTitle} query={listQuery} /> · {stack.pages}{' '}
                        {stack.pages === 1 ? 'page' : 'pages'}
                      </span>
                    </button>
                  )}
                  <AudioButton stack={stack} label={stack.name ? `@${stack.name}` : 'New tab'} />
                  {renaming?.id !== stack.id && (
                    <button
                      type="button"
                      className="stack-list-rename"
                      aria-label={`Rename ${stack.name ? `@${stack.name}` : 'New tab'}`}
                      title="Rename (F2)"
                      disabled={!canRename}
                      // Keeps the click from reaching the row: it would switch to the stack.
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => startRename(stack)}
                    >
                      ✎
                    </button>
                  )}
                  <button
                    type="button"
                    className="stack-list-close"
                    aria-label={`Close ${stack.name ? `@${stack.name}` : 'New tab'}`}
                    onClick={() => api.stacks.close(stack.id).catch(report)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
            {pageHits.length > 0 && (
              <>
                <p className="stack-list-heading">Pages</p>
                <ul aria-label="Matching pages">
                  {pageHits.map(({ stack, row }, i) => {
                    const n = shownStacks.length + i
                    return (
                      <li
                        key={`${stack.id}-${row.id}`}
                        id={listOptionId(n)}
                        className={n === listIndex ? 'selected' : undefined}
                        aria-selected={n === listIndex}
                        onMouseMove={() => n !== listIndex && setListSelected(n)}
                      >
                        <button
                          type="button"
                          className="stack-list-item"
                          title={row.url}
                          onClick={() => openStackPage(stack.id, row)}
                        >
                          <span className="stack-list-name">
                            <Highlight text={row.title || row.url} query={listQuery} />
                          </span>
                          <span className="stack-list-detail">
                            @{stack.name} · {row.url.slice(0, urlPrefixLength(row.url))}
                            <Highlight
                              text={row.url.slice(urlPrefixLength(row.url))}
                              query={listQuery}
                            />
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
            <button type="button" className="stack-list-new" onClick={newStack}>
              + New stack
            </button>
          </div>
        )}
      </div>
      {rows.length > 0 && searching && (
        <Results
          id={resultsId}
          rows={rows}
          hits={hits}
          selected={selectedHit}
          query={query}
          activeId={activeId}
          maxHeight={maxRowsFor(height) * ROW_HEIGHT * 1.5}
          onPick={(row) => {
            pick(row)
            endSearch()
          }}
          onSelect={setSelected}
        />
      )}
      {rows.length > 0 && !searching && (
        <div ref={tree}>
          <Tree
            label="Navigation stack"
            rows={rows}
            activeId={activeId}
            loading={loading}
            items={collapse(rows.length, activeIndex, maxRowsFor(height))}
            onPick={pick}
            onClose={closeRow}
            onMore={(button) => {
              opener.current = button
              setOverlayOpen(true)
            }}
            onLeave={() => void api.prompt.focusPage()}
            onType={startSearch}
          />
        </div>
      )}
      {overlayOpen && (
        <div
          ref={overlay}
          className="stack-overlay"
          role="dialog"
          aria-label="Full stack"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation()
              closeOverlay()
            }
          }}
        >
          <div className="stack-overlay-head">
            <span>
              {name ? `@${name}` : 'Stack'} · {rows.length} pages
            </span>
            <button type="button" aria-label="Close full stack" onClick={closeOverlay}>
              ×
            </button>
          </div>
          <Tree
            label="Full navigation stack"
            rows={rows}
            activeId={activeId}
            loading={loading}
            items={rows.map((_, index) => ({ kind: 'row', index }))}
            onPick={pick}
            onClose={closeRow}
            onType={startSearch}
          />
        </div>
      )}
    </div>
  )
}
