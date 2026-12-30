import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import type { StackRow, StackSummary } from '../ipc'
import { branchesAt, trailOf } from '../shared/trail'
import { leadsTo } from '../shared/walk'
import { Tree, treeKeys, type Leaving } from './PageTree'
import { ariaShortcut, AudioButton, counted, hint } from './parts'

/** How long a page that was asked for may take before a press counts from the current page again. */
const ASKED_MS = 3000

/** The crumb whose other branches are listed, and how far from the left edge they are drawn. */
interface Opened {
  id: number
  left: number
}

/**
 * The current stack's pages as one row: from the first page over the one on screen to the end of
 * its branch. A page with other branches has a button (↓) that lists them under the row, as a tree.
 * The list pushes the page down, because a page view covers whatever is behind it.
 */
export function Breadcrumbs({
  scroller,
  hintId,
  rows,
  activeId,
  leaving,
  loading,
  stack,
  onPick,
  onClose,
  onLeave,
  onType,
}: {
  /** The row of crumbs, which scrolls sideways. */
  scroller: RefObject<HTMLDivElement | null>
  /** The element that explains the keys. */
  hintId: string
  rows: StackRow[]
  activeId: number | null
  leaving: Leaving | null
  loading: boolean
  /** The stack in the list: its tab shows the current page, so its sound is that page's. */
  stack: StackSummary | undefined
  onPick: (row: StackRow) => void
  /** Undefined while closing is blocked (the assistant runs). */
  onClose: ((row: StackRow) => void) | undefined
  /** Escape in the row. */
  onLeave: () => void
  /** A character typed in the row or a list: search with it. */
  onType: (text: string) => void
}) {
  /** The end of the branch in use: going back along it keeps the pages after the current one. */
  const [leafId, setLeafId] = useState(activeId)
  const indexOf = (id: number | null) => rows.findIndex((row) => row.id === id)
  const activeAt = indexOf(activeId)
  if (leafId !== activeId && activeAt >= 0 && !leadsTo(rows, activeAt, indexOf(leafId))) {
    setLeafId(activeId)
  }
  const trail = useMemo(() => trailOf(rows, activeId, leafId), [rows, activeId, leafId])
  const branches = useMemo(() => trail.map((_, n) => branchesAt(rows, trail, n)), [rows, trail])

  const [opened, setOpened] = useState<Opened | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const listed = opened && branches.find((branch) => branch[0]!.id === opened.id)
  const openId = listed && listed.length > 1 ? opened.id : null
  const crumb = (id: number) =>
    scroller.current?.querySelector<HTMLElement>(`[data-row-id="${id}"]`) ?? null
  const open = (id: number) => {
    const from = crumb(id)?.getBoundingClientRect().left ?? 0
    const edge = scroller.current?.parentElement?.getBoundingClientRect().left ?? 0
    setOpened({ id, left: Math.max(0, Math.round(from - edge)) })
  }

  // Like a menu: the first page in it takes the keyboard, and anything elsewhere closes it.
  useEffect(() => {
    if (openId === null) return
    list.current?.querySelectorAll<HTMLElement>('[data-tree-item]')[1]?.focus()
    const close = () => setOpened(null)
    const elsewhere = (event: Event) => {
      const target = event.target
      if (!(target instanceof Element) || list.current?.contains(target)) return
      // The button itself closes it with its click.
      if (!target.closest('.crumb-branches[aria-expanded="true"]')) close()
    }
    document.addEventListener('pointerdown', elsewhere)
    document.addEventListener('focusin', elsewhere)
    // The web page took the keyboard.
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('pointerdown', elsewhere)
      document.removeEventListener('focusin', elsewhere)
      window.removeEventListener('blur', close)
    }
  }, [openId])

  // The current page stays in view when the row gets narrower (Undo beside it, a smaller window).
  useEffect(() => {
    const row = scroller.current
    if (!row) return
    const observer = new ResizeObserver(() =>
      row.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: 'nearest' }),
    )
    observer.observe(row)
    return () => observer.disconnect()
  }, [scroller])

  /** The crumb a press asked for, until its page has loaded: the next press goes on from there. */
  const asked = useRef<{ from: number | null; to: number; at: number } | null>(null)
  const step = (by: 1 | -1) => {
    const ids = trail.map((index) => rows[index]!.id).filter((id) => !leaving?.starts.has(id))
    const last = asked.current
    const waiting = last && last.from === activeId && Date.now() - last.at < ASKED_MS
    const from = ids.indexOf(waiting ? last.to : (activeId ?? -1))
    const to = from < 0 ? undefined : ids[from + by]
    if (to === undefined) return
    asked.current = { from: activeId, to, at: Date.now() }
    onPick(rows[indexOf(to)]!)
  }
  const latestStep = useRef(step)
  useEffect(() => {
    latestStep.current = step
  })
  useEffect(
    () =>
      window.antimony.stacks.onCommand((command) => {
        if (command === 'page-back') latestStep.current(-1)
        else if (command === 'page-forward') latestStep.current(1)
      }),
    [],
  )

  const type = (text: string) => {
    setOpened(null)
    onType(text)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement
    if (!target.hasAttribute('data-tree-item')) return
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    const crumbs = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-tree-item]'))
    const at = crumbs.indexOf(target)
    const row = rows[indexOf(Number(target.dataset.rowId))]
    if (!row) return
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: crumbs.length - 1 }[event.key]
    if (to !== undefined) crumbs[to]?.focus()
    else if (event.key === 'ArrowDown') open(row.id)
    else if (event.key === 'Enter' || event.key === ' ') onPick(row)
    else if (event.key === 'Delete') onClose?.(row)
    else return
    event.preventDefault()
  }

  return (
    <>
      <div
        ref={scroller}
        className="crumbs"
        style={
          {
            '--crumbs': trail.length,
            '--with-branches': branches.filter((branch) => branch.length > 1).length,
          } as CSSProperties
        }
        // A wheel that only turns one way scrolls the row too.
        onWheel={(event) => {
          if (event.deltaX === 0 && !event.ctrlKey) event.currentTarget.scrollLeft += event.deltaY
        }}
      >
        <ul
          role="tree"
          aria-orientation="horizontal"
          aria-label="Navigation stack"
          aria-describedby={hintId}
          onKeyDownCapture={treeKeys(onLeave, type)}
          onKeyDown={onKeyDown}
        >
          {trail.map((index, n) => {
            const row = rows[index]!
            const label = row.title || row.url
            const active = row.id === activeId
            const leavesAt = leaving?.starts.get(row.id)
            const others = branches[n]!.length - 1
            if (leavesAt !== undefined) {
              return (
                <li
                  key={row.id}
                  aria-hidden="true"
                  className="crumb-step leaving"
                  style={{ '--leaves-at': `${leavesAt}ms` } as CSSProperties}
                >
                  <span className={`crumb${active ? ' active' : ''}`}>
                    <span className="stack-row-title">{label}</span>
                  </span>
                </li>
              )
            }
            return (
              <li key={row.id} role="none" className="crumb-step">
                <div
                  role="treeitem"
                  aria-level={row.depth + 1}
                  aria-selected={active}
                  aria-current={active ? 'page' : undefined}
                  className={`crumb${active ? ' active' : ''}`}
                  title={row.url}
                  tabIndex={active ? 0 : -1}
                  data-tree-item=""
                  data-row-id={row.id}
                  onClick={() => onPick(row)}
                >
                  <span className="stack-row-title">{label}</span>
                  {active && loading && <span className="stack-loading" aria-label="Loading" />}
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
                </div>
                {others > 0 && (
                  <button
                    type="button"
                    className="crumb-branches"
                    aria-label={`${counted(others, 'more page')} opened from ${label}`}
                    title={`${counted(others, 'more page')} opened from here (↓)`}
                    aria-expanded={openId === row.id}
                    tabIndex={-1}
                    onClick={() => (openId === row.id ? setOpened(null) : open(row.id))}
                  >
                    +{others}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      </div>
      {openId !== null && (
        <div
          ref={list}
          className="crumb-list"
          style={{ '--left': `${opened!.left}px` } as CSSProperties}
        >
          <Tree
            key={openId}
            label="Other branches"
            hintId={hintId}
            rows={listed!}
            activeId={activeId}
            leaving={leaving}
            onPick={(row) => {
              setOpened(null)
              onPick(row)
              crumb(openId)?.focus()
            }}
            onClose={onClose}
            onLeave={() => {
              setOpened(null)
              crumb(openId)?.focus()
            }}
            onType={type}
          />
        </div>
      )}
    </>
  )
}
