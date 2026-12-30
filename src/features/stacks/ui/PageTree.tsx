// The current stack's pages as a tree, used by the tab list and by the branches of the breadcrumbs.
import { useMemo, useRef, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react'
import type { StackRow, StacksState, StackSummary } from '../ipc'
import { guides, type Guide } from '../shared/guides'
import { leadsTo, walk, type Step } from '../shared/walk'
import { ariaShortcut, AudioButton, hint, pageStepHint, PinButton } from './parts'

const LANE_PX = 12
/** Deeper branches share the last lane, so titles keep their room. */
const MAX_LANE = 8

/** Closed pages still drawn while they disappear one after another; main has closed them already. */
export interface Leaving {
  current: NonNullable<StacksState['current']>
  summary: StackSummary | undefined
  /** When each closed page starts to go, by row id. */
  starts: Map<number, number>
  /** The root was closed while it was shown: the whole stack goes, and main shows another one. */
  whole: boolean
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
  leavesAt,
  onPick,
  onPin,
  onClose,
}: {
  row: StackRow
  guide: Guide
  /** The page on screen: highlighted, with its × always there. */
  active: boolean
  loading: boolean
  /** The stack in the list: its tab shows the active page, so only that row can have sound. */
  stack: StackSummary | undefined
  /** Set on a page that is closed already: when it starts to disappear, in milliseconds. */
  leavesAt: number | undefined
  onPick: (row: StackRow) => void
  /** Undefined for the browser's own pages, which can't be pinned. */
  onPin: ((row: StackRow) => void) | undefined
  /** Undefined while closing is blocked (the assistant runs). */
  onClose: ((row: StackRow) => void) | undefined
}) {
  const label = row.title || row.url
  if (leavesAt !== undefined) {
    // Only a picture of the page: it can't be used, and assistive technology no longer has it.
    return (
      <li
        aria-hidden="true"
        className={`stack-row leaving${active ? ' active' : ''}`}
        style={{ '--leaves-at': `${leavesAt}ms` } as CSSProperties}
      >
        <GuideLines guide={guide} />
        <span className="stack-row-text">
          <span className="stack-row-title">{label}</span>
        </span>
      </li>
    )
  }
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
        <span className="stack-row-title">{label}</span>
      </span>
      {active && loading && <span className="stack-loading" aria-label="Loading" />}
      {active && stack && <AudioButton stack={stack} label={label} />}
      {onPin && <PinButton row={row} active={active} onPin={onPin} />}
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

/**
 * The keys of the tree, under it. Ctrl/Cmd+E works from anywhere, the others in the tree.
 * `trail`: the pages are shown as breadcrumbs, which ↓ opens the branches of.
 */
export function KeyHint({ id, trail = false }: { id: string; trail?: boolean }) {
  const keys: [key: string, what: string][] = [
    [hint('focus-tree'), 'current'],
    ['←', 'back'],
    ['→', 'forward'],
    ...(trail ? [['↓', 'other branches'] satisfies [string, string]] : []),
    ...(trail ? [[pageStepHint, 'open previous / next'] satisfies [string, string]] : []),
    ['Home', 'root'],
    ['End', 'leaf'],
    ['Enter', 'open'],
  ]
  return (
    <p className="stack-keys" id={id}>
      {keys.map(([key, what]) => (
        <span key={key}>
          <kbd>{key}</kbd> {what}{' '}
        </span>
      ))}
    </p>
  )
}

const STEPS: Record<string, Step> = {
  ArrowLeft: 'back',
  ArrowRight: 'forward',
  Home: 'root',
  End: 'leaf',
}

/**
 * Keys in a tree that leave it: Escape returns to the page (`onLeave`), and a printable character
 * (no Ctrl/Cmd/Alt; Space still opens the row) starts a search with it (`onType`).
 */
export function treeKeys(onLeave: () => void, onType: (text: string) => void) {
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
export function Tree({
  label,
  hintId,
  rows,
  activeId,
  leaving,
  loading = false,
  stack,
  onPick,
  onPin,
  onClose,
  onLeave,
  onType,
}: {
  label: string
  /** The element that explains the keys. */
  hintId: string
  rows: StackRow[]
  activeId: number | null
  leaving: Leaving | null
  /** Whether the page on screen loads, and its stack for the sound; the breadcrumbs show both. */
  loading?: boolean
  stack?: StackSummary | undefined
  onPick: (row: StackRow) => void
  onPin: ((row: StackRow) => void) | undefined
  onClose: ((row: StackRow) => void) | undefined
  /** Escape in the tree. */
  onLeave: () => void
  /** A character typed in the tree: search with it. */
  onType: (text: string) => void
}) {
  const lines = useMemo(() => guides(rows), [rows])
  /** The page → leads back to: the furthest one focused on this branch. */
  const trail = useRef<number | null>(null)
  const indexOf = (id: number | null) => rows.findIndex((row) => row.id === id)
  const rowOf = (target: EventTarget) =>
    target instanceof HTMLElement && target.hasAttribute('data-tree-item')
      ? indexOf(Number(target.dataset.rowId))
      : -1

  const onFocus = (event: FocusEvent<HTMLElement>) => {
    const at = rowOf(event.target)
    if (at >= 0 && !leadsTo(rows, at, indexOf(trail.current))) trail.current = rows[at]!.id
  }
  // ← → Home End follow the branch, ↑ ↓ go from row to row.
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    const at = rowOf(event.target)
    if (at < 0) return
    const step = STEPS[event.key]
    const tree = event.currentTarget
    let to: HTMLElement | null | undefined
    if (step) {
      const index = walk(rows, at, step, [indexOf(trail.current), indexOf(activeId)])
      to = tree.querySelector<HTMLElement>(`[data-row-id="${rows[index]!.id}"]`)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const items = Array.from(tree.querySelectorAll<HTMLElement>('[data-tree-item]'))
      to = items[items.indexOf(event.target as HTMLElement) + (event.key === 'ArrowDown' ? 1 : -1)]
    } else return
    event.preventDefault()
    to?.focus()
  }
  return (
    <ul
      role="tree"
      aria-label={label}
      className="stack-tree"
      onKeyDownCapture={treeKeys(onLeave, onType)}
      aria-describedby={hintId}
      onFocus={onFocus}
      onKeyDown={onKeyDown}
    >
      {rows.map((row, index) => (
        <Row
          key={row.id}
          row={row}
          guide={lines[index]!}
          active={row.id === activeId}
          loading={loading}
          stack={stack}
          leavesAt={leaving?.starts.get(row.id)}
          onPick={onPick}
          onPin={onPin}
          onClose={onClose}
        />
      ))}
    </ul>
  )
}
