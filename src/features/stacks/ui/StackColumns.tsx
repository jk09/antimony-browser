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
import type { AgentState } from '../../agent/ipc'
import type { NavigationState } from '../../navigation/ipc'
import {
  SYSTEM_STACK,
  type StackCommand,
  type StackPageRow,
  type StackPages,
  type StackRow,
  type StacksState,
  type StackSummary,
} from '../ipc'
import { shortcutLabel } from '../shared/keys'
import { guides, type Guide } from '../shared/guides'
import { slug, uniqueName } from '../shared/tree'
import { matchRanges, queryWords, searchPages, urlPrefixLength } from '../shared/search'
import { LookPicker } from './LookPicker'
import { ResizeEdge } from './ResizeEdge'
import { StackBadge } from './StackBadge'

/** Limits of the stacks column; the pages take the rest of the panel. */
export const COLUMN_WIDTH = { min: 120, max: 600 }
export const DEFAULT_COLUMN_WIDTH = 180
/** Pages of all stacks the stack list's search shows at most. */
export const MAX_PAGE_HITS = 50
/** How long a mouse click on a stack waits for a second click (rename) before switching. */
export const RENAME_CLICK_MS = 250
const LANE_PX = 12
/** Deeper branches share the last lane, so titles keep their room. */
const MAX_LANE = 8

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

/** A stack's name as shown; `@name` is only how the prompt refers to it. */
const labelOf = (stack: { name: string }) => stack.name || 'New tab'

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

/** Moves focus between the tree's rows with ↑ ↓ Home End. */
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

/** The lines from the pages above to this page's dot, and on to the pages opened from it. */
function GuideLines({ guide }: { guide: Guide }) {
  const x = (lane: number) => Math.min(lane, MAX_LANE) * LANE_PX + LANE_PX / 2
  const at = x(guide.lane)
  const fromLeft = guide.from === 'left' ? x(guide.lane - 1) : at
  return (
    <span className="stack-guides" style={{ width: at + LANE_PX / 2 + 2 }} aria-hidden="true">
      {[...new Set(guide.through.map(x))].map((left) => (
        <span key={left} className="stack-guide" style={{ left }} />
      ))}
      {guide.from === 'above' && <span className="stack-guide up" style={{ left: at }} />}
      {fromLeft < at && (
        <span className="stack-guide branch" style={{ left: fromLeft, width: at - fromLeft }} />
      )}
      {guide.down && <span className="stack-guide down" style={{ left: at }} />}
      <span className="stack-dot" style={{ left: at }} />
    </span>
  )
}

function Row({
  row,
  guide,
  active,
  loading,
  stack,
  onPick,
  onClose,
}: {
  row: StackRow
  guide: Guide
  active: boolean
  loading: boolean
  /** The stack in the list: its tab shows the active page, so only that row can have sound. */
  stack: StackSummary | undefined
  onPick: (row: StackRow) => void
  /** Undefined while closing is blocked (the assistant runs). */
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
      <GuideLines guide={guide} />
      <span className="stack-row-text">
        <span className="stack-row-title">
          {label}
          {active && loading && <span className="stack-loading" aria-label="Loading" />}
        </span>
      </span>
      {active && stack && <AudioButton stack={stack} label={label} />}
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
function treeKeys(onLeave: () => void, onType: (text: string) => void) {
  return (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement
    if (!target.hasAttribute('data-tree-item') || event.nativeEvent.isComposing) return
    const consume = () => {
      event.preventDefault()
      event.stopPropagation()
    }
    if (event.key === 'Escape') {
      consume()
      onLeave()
    } else if (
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

/** The stack's pages with their guide lines. */
function Tree({
  label,
  rows,
  activeId,
  loading,
  stack,
  onPick,
  onClose,
  onLeave,
  onType,
}: {
  label: string
  rows: StackRow[]
  activeId: number | null
  loading: boolean
  stack: StackSummary | undefined
  onPick: (row: StackRow) => void
  onClose: ((row: StackRow) => void) | undefined
  /** Escape in the tree. */
  onLeave: () => void
  /** A character typed in the tree: search with it. */
  onType: (text: string) => void
}) {
  const lines = useMemo(() => guides(rows), [rows])
  return (
    <ul
      role="tree"
      aria-label={label}
      className="stack-tree"
      onKeyDownCapture={treeKeys(onLeave, onType)}
      onKeyDown={moveFocus}
    >
      {rows.map((row, index) => (
        <Row
          key={row.id}
          row={row}
          guide={lines[index]!}
          active={row.id === activeId}
          loading={loading}
          stack={stack}
          onPick={onPick}
          onClose={onClose}
        />
      ))}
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
 * The stacks panel's content, two columns side by side: all stacks, and the current stack's pages
 * with guide lines from each page to the ones opened from it. Clicking a stack switches to it;
 * clicking a page goes to it and leaves the tree as it is. `onReveal` shows the panel, before
 * Ctrl/Cmd+E focuses something in it.
 */
export function StackColumns({ onReveal }: { onReveal?: () => void }) {
  const api = window.antimony
  const stacks = useLive<StacksState>(api.stacks.state, api.stacks.onChanged)
  const agent = useLive<AgentState>(api.agent.state, api.agent.onStateChanged)
  const [navigation, setNavigation] = useState<NavigationState | null>(null)
  const [columnWidth, setColumnWidth] = useState(DEFAULT_COLUMN_WIDTH)
  const panel = useRef<HTMLDivElement>(null)
  const tree = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const resultsId = useId()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  // Set when the search closes: the active row takes focus once the tree is back.
  const refocusTree = useRef(false)
  const list = useRef<HTMLDivElement>(null)
  const listId = useId()
  const [listText, setListText] = useState('')
  /** What the list is searched for: `@name`, as typed in the prompt, finds the name too. */
  const listQuery = useMemo(() => listText.replace(/(^|\s)@/g, '$1'), [listText])
  const [listSelected, setListSelected] = useState(0)
  /** The stack being dragged in the list and the gap it would drop into (0 = above the first). */
  const [drag, setDrag] = useState<{ id: string; gap: number | null } | null>(null)
  /** The stack whose name is being edited in the list, and the text typed so far. */
  const [renaming, setRenaming] = useState<{ id: string; text: string } | null>(null)
  /** The stack whose colour and icon are being chosen, and where in the panel. */
  const [styling, setStyling] = useState<{ id: string; top: number } | null>(null)
  /** A mouse click's switch waits briefly, so a double-click can rename instead. */
  const pendingSwitch = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** A stack moved with Alt+↑/↓: its row's button takes focus again once the list re-renders. */
  const refocusStack = useRef<string | null>(null)
  const [allPages, setAllPages] = useState<StackPages[]>([])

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
  // The active page and the current stack stay in view.
  const currentStackId = current?.id
  useEffect(() => {
    tree.current
      ?.querySelector<HTMLElement>('[aria-current="page"]')
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [currentStackId, activeId, searching])
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('li.current')?.scrollIntoView?.({ block: 'nearest' })
  }, [currentStackId])

  const pick = (row: StackRow) => {
    if (row.id !== activeId) api.stacks.goToNode(row.id).catch(report)
  }

  const blocked = running ? 'Stop the assistant first to switch stacks' : undefined

  const reload = () => {
    if (activeId !== null && !onSystem) api.navigation.reload().catch(report)
  }
  const newStack = () => {
    if (running) return
    api.stacks.create().catch(report)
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
  const closeRow = running
    ? undefined
    : (row: StackRow) => {
        api.stacks.closeNode(row.id).catch(report)
      }
  const closeActive = () => {
    if (!running && activeId !== null) api.stacks.closeNode(activeId).catch(report)
  }

  // Ctrl+[Shift+]Tab: the stacks as they were when the cycle started (most recent first) and the
  // highlighted one; releasing Ctrl switches to it. The ref is what the handlers read.
  const cycleRef = useRef<Cycle | null>(null)
  const [cycle, setCycleState] = useState<Cycle | null>(null)
  const setCycle = (next: Cycle | null) => {
    cycleRef.current = next
    setCycleState(next)
  }
  const cycleStep = (step: 1 | -1) => {
    const open = cycleRef.current
    if (open) {
      const count = open.order.length
      setCycle({ ...open, index: (open.index + step + count) % count })
      return
    }
    const order = stacks?.recent ?? []
    if (running || order.length < 2) return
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
    if (panel.current?.contains(document.activeElement)) {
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
        else if (command === 'cycle-end' || command === 'cycle-cancel') {
          run.cycleEnd(command === 'cycle-end')
        }
      }),
    [api],
  )
  const target = cycle ? cycle.order[cycle.index] : undefined

  // The stack list's search: stacks whose name or root title has every word, then pages of any
  // stack (title or URL). Ctrl+Tab shows the whole list while it highlights a stack.
  const listWords = queryWords(listQuery)
  const allStacks = stacks?.stacks ?? []
  /** The System stack stays on top of the user's order, which main counts without it. */
  const pinned = allStacks[0]?.system ? 1 : 0
  const ownCount = allStacks.length - pinned
  const shownStacks =
    listWords.length === 0 || cycle
      ? allStacks
      : allStacks.filter((stack) => {
          const text = `${stack.name}\n${stack.rootTitle}`.toLowerCase()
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
  const loadPages = () => {
    api.stacks.pages().then(setAllPages).catch(report)
  }
  const clearListSearch = () => {
    setListText('')
    setListSelected(0)
  }
  // Reordering (drag-and-drop, Alt+↑/↓) works on the whole list: not while it is filtered or
  // while Ctrl+Tab highlights a stack. It stays on while the assistant runs: moving loses nothing.
  const canReorder = listWords.length === 0 && !cycle
  /** Moves a stack from position `from` to the gap `gap` of the shown order (as main will). */
  const moveStack = (id: string, from: number, gap: number) => {
    const to = gap > from ? gap - 1 : gap
    const index = Math.max(0, to - pinned)
    if (index !== from - pinned) api.stacks.move(id, index).catch(report)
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
    if (event.key === 'Escape') {
      event.preventDefault()
      void api.prompt.focusPage()
      return
    }
    if (step === undefined) return
    if (!event.altKey) {
      event.preventDefault()
      const buttons = list.current?.querySelectorAll<HTMLElement>(
        '[data-stack-id] .stack-list-item',
      )
      buttons?.[n + step]?.focus()
      return
    }
    if (!canReorder) return
    event.preventDefault()
    const to = n + step
    if (stack.system || to < pinned || to >= allStacks.length) return
    refocusStack.current = stack.id
    api.stacks.move(stack.id, to - pinned).catch(report)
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
    if (running) return
    clearListSearch()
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
    if (event.detail === 0 || !canRename || stack.system) return switchStack(stack)
    if (event.detail === 1) {
      pendingSwitch.current = setTimeout(() => {
        pendingSwitch.current = null
        switchStack(stack)
      }, RENAME_CLICK_MS)
    }
  }
  // Renaming (double-click or F2): like switching, not while the assistant runs or during Ctrl+Tab.
  const canRename = !running && !cycle
  const startRename = (stack: StackSummary) => {
    cancelPendingSwitch()
    if (canRename && !stack.system) setRenaming({ id: stack.id, text: stack.name })
  }
  const endRename = (save: boolean) => {
    const edit = renaming
    if (!edit) return
    setRenaming(null)
    refocusStack.current = edit.id
    if (save && slug(edit.text)) api.stacks.rename(edit.id, edit.text).catch(report)
  }
  /** The name the typed text would give: slugged, -2… when another stack has it. */
  const renamePreview = (edit: { id: string; text: string }) => {
    const asked = slug(edit.text)
    const others = new Set(allStacks.filter((s) => s.id !== edit.id).map((s) => s.name))
    return asked ? uniqueName(asked, others) : ''
  }
  // Colour and icon can change while the assistant runs: nothing is lost.
  const toggleLook = (event: ReactMouseEvent<HTMLButtonElement>, stack: StackSummary) => {
    if (styling?.id === stack.id) return setStyling(null)
    const top = panel.current?.getBoundingClientRect().top ?? 0
    setStyling({ id: stack.id, top: event.currentTarget.getBoundingClientRect().bottom - top + 2 })
  }
  const styled = styling && allStacks.find((stack) => stack.id === styling.id)
  const endLook = (refocus: boolean) => {
    if (refocus && styling) refocusStack.current = styling.id
    setStyling(null)
  }
  const openStackPage = (stackId: string, row: StackPageRow) => {
    if (running) return
    clearListSearch()
    api.stacks.openPage(stackId, row.id).catch(report)
  }
  const focusCurrentStack = () =>
    list.current?.querySelector<HTMLElement>('li.current .stack-list-item')?.focus()
  const onListSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step !== undefined) {
      event.preventDefault()
      if (listWords.length === 0) focusCurrentStack()
      else if (listCount > 0) setListSelected((listIndex + step + listCount) % listCount)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (listIndex < 0 || listWords.length === 0) return
      if (listIndex < shownStacks.length) switchStack(shownStacks[listIndex]!)
      else {
        const hit = pageHits[listIndex - shownStacks.length]!
        openStackPage(hit.stack.id, hit.row)
      }
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (listText !== '') clearListSearch()
      else void api.prompt.focusPage()
    }
  }

  // The search's selection and the stack Ctrl+Tab highlights are scrolled into view.
  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>('.selected, .target')
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [listIndex, target])

  return (
    <div className="stack-columns" ref={panel}>
      <section
        className="stack-column stack-list"
        aria-label="All stacks"
        style={{ width: columnWidth }}
        ref={list}
      >
        <div className="stack-toolbar">
          <input
            className="stack-search"
            type="text"
            role="combobox"
            aria-label="Search stacks and pages"
            aria-autocomplete="list"
            aria-expanded={listCount > 0}
            aria-controls={`${listId}-options`}
            aria-activedescendant={
              listWords.length > 0 && listIndex >= 0 ? listOptionId(listIndex) : undefined
            }
            placeholder={`Search ${ownCount} ${ownCount === 1 ? 'stack' : 'stacks'}`}
            title="Search all stacks and their pages (Ctrl+Tab switches stacks)"
            spellCheck={false}
            autoComplete="off"
            value={listText}
            onFocus={loadPages}
            onChange={(event) => {
              setListText(event.target.value)
              setListSelected(0)
            }}
            onKeyDown={onListSearchKey}
          />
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
        </div>
        {listWords.length > 0 && (
          <span className="visually-hidden" role="status">
            {`${shownStacks.length} ${shownStacks.length === 1 ? 'stack' : 'stacks'}, ${pageHits.length} ${pageHits.length === 1 ? 'page' : 'pages'}`}
          </span>
        )}
        <div className="stack-scroll">
          {listWords.length > 0 && listCount === 0 && (
            <p className="stack-list-note">No matching stacks or pages</p>
          )}
          <ul id={`${listId}-options`}>
            {shownStacks.map((stack, n) => (
              <li
                key={stack.id}
                id={listOptionId(n)}
                data-stack-id={stack.id}
                draggable={canReorder && !stack.system}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = 'move'
                  // Dropped into the prompt it is a reference, so it keeps the @.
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
                {stack.system ? (
                  <span className="stack-look system">
                    <StackBadge color={stack.color} icon={stack.icon} system />
                  </span>
                ) : (
                  <button
                    type="button"
                    className="stack-look"
                    aria-label={`Colour and icon of ${labelOf(stack)}`}
                    aria-haspopup="dialog"
                    aria-expanded={styling?.id === stack.id}
                    title="Change colour and icon"
                    onClick={(event) => toggleLook(event, stack)}
                  >
                    <StackBadge color={stack.color} icon={stack.icon} />
                  </button>
                )}
                {renaming?.id === stack.id ? (
                  <span className="stack-list-item stack-rename">
                    <input
                      className="stack-rename-input"
                      aria-label={`New name for ${labelOf(stack)}`}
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
                        ? `Enter: ${renamePreview(renaming)} · Escape: cancel`
                        : 'Use letters or digits · Escape: cancel'}
                    </span>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="stack-list-item"
                    aria-current={stack.id === current?.id ? 'true' : undefined}
                    disabled={running}
                    title={
                      (blocked ??
                        [
                          canRename && !stack.system && 'Double-click or F2 to rename',
                          canReorder && !stack.system && 'drag or Alt+↑/↓ to reorder',
                        ]
                          .filter(Boolean)
                          .join('; ')) ||
                      undefined
                    }
                    aria-keyshortcuts={
                      [
                        canRename && !stack.system && 'F2',
                        canReorder && !stack.system && 'Alt+ArrowUp Alt+ArrowDown',
                      ]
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
                      <Highlight text={labelOf(stack)} query={listQuery} />
                    </span>
                    <span className="stack-list-detail">
                      {stack.pages} {stack.pages === 1 ? 'page' : 'pages'} ·{' '}
                      <Highlight text={stack.rootTitle} query={listQuery} />
                    </span>
                  </button>
                )}
                <AudioButton stack={stack} label={labelOf(stack)} />
                {!stack.system && renaming?.id !== stack.id && (
                  <button
                    type="button"
                    className="stack-list-rename"
                    aria-label={`Rename ${labelOf(stack)}`}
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
                  aria-label={`Close ${labelOf(stack)}`}
                  title="Close stack"
                  disabled={running}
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
                        disabled={running}
                        onClick={() => openStackPage(stack.id, row)}
                      >
                        <span className="stack-list-name">
                          <Highlight text={row.title || row.url} query={listQuery} />
                        </span>
                        <span className="stack-list-detail">
                          {stack.name} · {row.url.slice(0, urlPrefixLength(row.url))}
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
        </div>
        <ResizeEdge
          label="Resize stack list"
          width={columnWidth}
          limits={COLUMN_WIDTH}
          onResize={setColumnWidth}
        />
      </section>
      <section className="stack-column stack-pages" aria-label="Pages of the stack">
        <div className="stack-toolbar">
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
        </div>
        {rows.length === 0 && <p className="stack-list-note">No pages yet</p>}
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
        {rows.length > 0 && !searching && (
          <div ref={tree} className="stack-scroll">
            <Tree
              label="Navigation stack"
              rows={rows}
              activeId={activeId}
              loading={loading}
              stack={allStacks.find((stack) => stack.id === currentStackId)}
              onPick={pick}
              onClose={closeRow}
              onLeave={() => void api.prompt.focusPage()}
              onType={startSearch}
            />
          </div>
        )}
      </section>
      {styling && styled && (
        <LookPicker
          key={styled.id}
          stack={styled}
          label={labelOf(styled)}
          top={styling.top}
          onChange={(look) => api.stacks.setLook(styled.id, look).catch(report)}
          onClose={endLook}
        />
      )}
    </div>
  )
}
