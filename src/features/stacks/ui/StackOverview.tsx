import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import type { AgentState } from '../../agent/ipc'
import type { IndexedPage, IndexedStack, StacksState, StackSummary } from '../ipc'
import {
  prepareStacks,
  queryWords,
  searchStacks,
  topicExcerpt,
  type StackHit,
} from '../shared/search'
import { slug, uniqueName } from '../shared/tree'
import { LookPicker } from './LookPicker'
import { AudioButton, counted, Highlight, hint, labelOf, useLive, WindowIcon } from './parts'
import { StackBadge } from './StackBadge'
import { useNear } from './useNear'

/** Matching pages a card lists. */
const MAX_LISTED = 3

const report = (reason: unknown) => console.error(reason)

/** The page behind the overview: its picture and the stack it was taken in. */
interface Behind {
  picture: string | null
  stackId: string | null
}

/** Resolves when the picture can be drawn at once, or never will be. */
async function decoded(url: string): Promise<void> {
  const image = new Image()
  image.src = url
  await image.decode?.().catch(report)
}

/** Resolves after the next frame; a window out of sight draws none, so not much later than that. */
const painted = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 50)
    requestAnimationFrame(() => setTimeout(resolve))
  })

/** The page's picture where the page is, under the see-through overview. */
function PagePicture({ picture }: { picture: string | null }) {
  const [style, setStyle] = useState<CSSProperties>()
  useLayoutEffect(() => {
    const place = () => {
      const area = document.querySelector('.page-area')?.getBoundingClientRect()
      if (area) {
        setStyle({ left: area.left, top: area.top, width: area.width, height: area.height })
      }
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [])
  return (
    <div className="overview-behind" style={style} aria-hidden="true">
      {picture && <img src={picture} alt="" draggable={false} />}
    </div>
  )
}

/** The picture of the page last visited in a stack, asked for when its card comes into view. */
function CardPicture({ stack }: { stack: StackSummary }) {
  const box = useRef<HTMLSpanElement>(null)
  const near = useNear(box)
  const [picture, setPicture] = useState<string | null>(null)
  useEffect(() => {
    if (!near || stack.system) return
    let stale = false
    window.antimony.stacks
      .historyCovers(stack.id)
      .then(([cover]) => {
        if (!stale) setPicture(cover?.picture ?? null)
      })
      .catch(report)
    return () => {
      stale = true
    }
  }, [near, stack.id, stack.system])
  return (
    <span className="overview-picture" ref={box} aria-hidden="true">
      {picture ? (
        <img src={picture} alt="" draggable={false} />
      ) : (
        <StackBadge color={stack.color} icon={stack.icon} system={stack.system} />
      )}
    </span>
  )
}

/**
 * All stacks as cards over the whole window, to switch between them. Ctrl+Tab opens it on the
 * stack used before the current one and, pressed again, goes on to older ones; it stays open when
 * the keys go up, until a stack is chosen or Escape is pressed. The window shows through it. Typing searches the stacks' names and
 * their pages' titles, addresses and topics. The page view would cover it, so main hides that
 * while it is open (`overviewShown`).
 */
export function StackOverview() {
  const api = window.antimony
  const stacks = useLive<StacksState>(api.stacks.state, api.stacks.onChanged)
  const agent = useLive<AgentState>(api.agent.state, api.agent.onStateChanged)
  const running = agent !== null && agent.status !== 'idle'
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState<IndexedStack[]>([])
  /** The highlighted stack; Enter switches to it. */
  const [selected, setSelected] = useState<string | null>(null)
  /** The stack being dragged and the gap it would drop into (0 = before the first). */
  const [drag, setDrag] = useState<{ id: string; gap: number | null } | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; text: string } | null>(null)
  /** The stack whose colour and icon are being chosen, and where. */
  const [styling, setStyling] = useState<{ id: string; left: number; top: number } | null>(null)
  /**
   * What shows through: the page's picture, over the page area, and the stack it belongs to. Null
   * while that is fetched; the overview has the keyboard already but can't be seen.
   */
  const [behind, setBehind] = useState<Behind | null>(null)
  /** Counts openings, so that a picture arriving after the overview closed is dropped. */
  const opening = useRef(0)
  const box = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const recent = useRef<string[] | null>(null)
  const id = useId()

  const all = useMemo(() => stacks?.stacks ?? [], [stacks])
  const currentId = stacks?.current?.id ?? null
  const searching = queryWords(query).length > 0

  // Everything a search compares is prepared here, once per opening, not on each key press.
  const pagesOf = useMemo(
    () => new Map(index.map((stack) => [stack.id, new Map(stack.pages.map((p) => [p.id, p]))])),
    [index],
  )
  const prepared = useMemo(() => {
    const pages = new Map(index.map((stack) => [stack.id, stack.pages]))
    return prepareStacks(all.map((stack) => ({ ...stack, pages: pages.get(stack.id) ?? [] })))
  }, [all, index])
  const hits = useMemo(
    // `@name`, as typed in the prompt, finds the name too.
    () => searchStacks(prepared, query.replace(/(^|\s)@/g, '$1')),
    [prepared, query],
  )
  const shown = useMemo((): { stack: StackSummary; pages: StackHit['pages'] }[] => {
    if (!searching) return all.map((stack) => ({ stack, pages: [] }))
    const byId = new Map(all.map((stack) => [stack.id, stack]))
    return hits.flatMap((hit) => {
      const stack = byId.get(hit.id)
      return stack ? [{ stack, pages: hit.pages }] : []
    })
  }, [all, hits, searching])
  // A search starts at its best match; a closed stack hands the highlight to the first one.
  const at = Math.max(
    0,
    shown.findIndex(({ stack }) => stack.id === selected),
  )
  const target = shown[at]

  const focusSearch = () => search.current?.focus()
  const loadIndex = useCallback(() => {
    api.stacks.searchIndex().then(setIndex).catch(report)
  }, [api])

  const dismiss = useCallback(() => {
    opening.current++
    setOpen(false)
    setBehind(null)
    setQuery('')
    setDrag(null)
    setRenaming(null)
    setStyling(null)
  }, [])
  /** Closes the overview; the page is visible again when this resolves. */
  const close = async () => {
    dismiss()
    await api.stacks.overviewShown(false)
  }
  const leave = () => {
    close()
      .then(() => api.prompt.focusPage())
      .catch(report)
  }
  const choose = async (stackId: string, pageId?: number) => {
    if (running) return
    try {
      // Before the page shows again, so the one that is left doesn't flash.
      if (pageId === undefined) await api.stacks.switch(stackId)
      else await api.stacks.openPage(stackId, pageId)
    } catch (reason) {
      report(reason)
    }
    // A stack in a window of its own: that window has the keyboard now, not the page behind.
    if (all.find((stack) => stack.id === stackId)?.ownWindow) close().catch(report)
    else leave()
  }
  const openWindow = (stack: StackSummary) => {
    if (running || stack.system) return
    if (stack.ownWindow) return void choose(stack.id)
    // The page shows again first; the new window then takes the keyboard.
    close()
      .then(() => api.stacks.openWindow(stack.id))
      .catch(report)
  }

  const step = (by: 1 | -1) => {
    // In a search through its results, else like Ctrl+Tab always did: last used first.
    const order = searching
      ? shown.map(({ stack }) => stack.id)
      : (recent.current ?? stacks?.recent ?? [])
    if (order.length === 0) return
    const from = open ? order.indexOf(target?.stack.id ?? '') : 0
    setSelected(order[(from + by + order.length) % order.length]!)
  }
  const show = (by: 1 | -1 | 0) => {
    if (running) return
    if (by !== 0) step(by)
    else if (!open) setSelected(currentId)
    if (open) return
    setOpen(true)
    loadIndex()
    void reveal()
  }
  /** Shows the overview over a picture of the page, then lets main hide the page itself. */
  const reveal = async () => {
    const mine = ++opening.current
    const picture = await api.stacks.coverForOverview().catch((reason: unknown) => {
      report(reason)
      return null
    })
    if (picture) await decoded(picture)
    if (mine !== opening.current) return
    setBehind({ picture, stackId: currentId })
    // Drawn before the page goes, or the empty page area would flash.
    await painted()
    if (mine === opening.current) await api.stacks.overviewShown(true).catch(report)
  }

  // A command can arrive before the state sent just ahead of it is rendered.
  useEffect(
    () =>
      api.stacks.onChanged((state) => {
        recent.current = state.recent
      }),
    [api],
  )

  // Read by the listeners, subscribed once.
  const latest = useRef({ open, show, close })
  useLayoutEffect(() => {
    latest.current = { open, show, close }
  })
  useEffect(
    () =>
      api.stacks.onCommand((command) => {
        const run = latest.current
        if (command === 'overview') run.show(0)
        else if (command === 'overview-next') run.show(1)
        else if (command === 'overview-previous') run.show(-1)
        else if (command === 'overview-close') dismiss()
      }),
    [api, dismiss],
  )
  // The prompt, its field of view and the assistant are behind the overview: asked for, it goes.
  useEffect(() => {
    const give = () => {
      if (latest.current.open) latest.current.close().catch(report)
    }
    const stops = [
      api.prompt.onOpen(give),
      api.prompt.onFieldOfView(give),
      api.prompt.onToggle(give),
      api.agent.onStateChanged((state) => state.status !== 'idle' && give()),
    ]
    return () => stops.forEach((stop) => stop())
  }, [api])

  useLayoutEffect(() => {
    if (open) search.current?.focus()
  }, [open])
  useEffect(() => {
    if (!open) return
    box.current
      ?.querySelector<HTMLElement>('.overview-card.selected')
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [open, at, query])

  if (!open) return null

  /** The System stack stays first in the user's order, which main counts without it. */
  const pinned = all[0]?.system ? 1 : 0
  const canReorder = !searching
  const move = (stack: StackSummary, from: number, to: number) => {
    if (!canReorder || stack.system || to < pinned || to >= all.length || to === from) return
    api.stacks.move(stack.id, to - pinned).catch(report)
  }
  const onDragOver = (event: DragEvent<HTMLLIElement>, n: number) => {
    if (!drag) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const rect = event.currentTarget.getBoundingClientRect()
    const gap = event.clientX < rect.left + rect.width / 2 ? n : n + 1
    if (gap !== drag.gap) setDrag({ ...drag, gap })
  }
  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    const from = all.findIndex((stack) => stack.id === drag?.id)
    if (drag && drag.gap !== null && from >= 0) {
      move(all[from]!, from, Math.max(pinned, drag.gap > from ? drag.gap - 1 : drag.gap))
    }
    setDrag(null)
  }

  const startRename = (stack: StackSummary) => {
    if (running || stack.system) return
    setSelected(stack.id)
    setRenaming({ id: stack.id, text: stack.name })
  }
  const endRename = (save: boolean, refocus = true) => {
    if (!renaming) return
    setRenaming(null)
    if (save && slug(renaming.text)) api.stacks.rename(renaming.id, renaming.text).catch(report)
    if (refocus) focusSearch()
  }
  /** The name the typed text would give: slugged, -2… when another stack has it. */
  const renamePreview = (edit: { id: string; text: string }) => {
    const asked = slug(edit.text)
    const others = new Set(all.filter((s) => s.id !== edit.id).map((s) => s.name))
    return asked ? uniqueName(asked, others) : ''
  }
  const toggleLook = (event: ReactMouseEvent<HTMLButtonElement>, stack: StackSummary) => {
    if (styling?.id === stack.id) return setStyling(null)
    const { left, bottom } = event.currentTarget.getBoundingClientRect()
    setStyling({ id: stack.id, left, top: bottom + 2 })
  }
  const styled = styling && all.find((stack) => stack.id === styling.id)

  const closeStack = (stack: StackSummary) => {
    // The highlight goes to the next card, not back to the first.
    if (stack.id === target?.stack.id) {
      setSelected((shown[at + 1] ?? shown[at - 1])?.stack.id ?? null)
    }
    api.stacks.close(stack.id).catch(report).then(focusSearch, report)
  }

  /** Cards per row, as laid out now. */
  const columns = () => {
    const cards = Array.from(box.current?.querySelectorAll<HTMLElement>('.overview-card') ?? [])
    const below = cards.findIndex((card) => card.offsetTop > cards[0]!.offsetTop)
    return below === -1 ? cards.length : below
  }
  const select = (n: number) => {
    const next = shown[Math.max(0, Math.min(n, shown.length - 1))]
    if (next) setSelected(next.stack.id)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || !box.current) return
    const element = event.target as HTMLElement
    if (event.key === 'Tab') {
      // Ctrl+Tab comes from main. Tab goes from card to card, not through the buttons on them, and
      // so never leaves the overview; focus stays in the search, where Enter switches.
      if (event.ctrlKey) return
      event.preventDefault()
      focusSearch()
      if (shown.length > 0) select((at + (event.shiftKey ? -1 : 1) + shown.length) % shown.length)
      return
    }
    // Colour, icon and the new name have keys of their own.
    if (element.closest('.stack-look-picker, .stack-rename')) return
    const consume = () => {
      event.preventDefault()
      event.stopPropagation()
    }
    if (event.key === 'Escape') {
      consume()
      leave()
      return
    }
    const plain = !event.ctrlKey && !event.metaKey && !event.shiftKey
    const arrow = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[event.key]
    const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown'
    if (arrow !== undefined && plain && target) {
      consume()
      if (event.altKey) {
        if (vertical) move(target.stack, at, at + arrow)
      } else if (!vertical) select(at + arrow)
      else {
        const to = at + arrow * columns()
        // Up from the first row stays; down past a short last row goes to the last card.
        if (to >= 0) select(to)
      }
    } else if ((event.key === 'Home' || event.key === 'End') && plain && !query) {
      consume()
      select(event.key === 'Home' ? 0 : shown.length - 1)
    } else if (event.key === 'F2' && target) {
      consume()
      startRename(target.stack)
    } else if (event.key === 'Delete' && plain && !event.altKey && !query && target) {
      // The × of a card is out of Tab's reach. While searching, Delete edits the text.
      consume()
      if (!event.repeat) closeStack(target.stack)
    } else if (event.key === 'Enter' && element === search.current) {
      consume()
      if (!target) return
      if (event.shiftKey) return openWindow(target.stack)
      const page = event.ctrlKey || event.metaKey ? target.pages[0]?.id : undefined
      void choose(target.stack.id, page)
    }
  }

  const pageCount = shown.reduce((sum, { pages }) => sum + pages.length, 0)
  const cardId = (stack: StackSummary) => `${id}-${stack.id}`

  return (
    <>
      {/* Another stack's page took its place (the current one was closed here): not this picture. */}
      {behind && <PagePicture picture={behind.stackId === currentId ? behind.picture : null} />}
      <div
        ref={box}
        className={behind ? 'stack-overview' : 'stack-overview opening'}
        role="dialog"
        aria-modal="true"
        aria-label="All stacks"
        onKeyDown={onKeyDown}
        onMouseDown={(event) => {
          // A press beside the cards must not take the keyboard from the search.
          if (
            !(event.target as Element).closest('button, input, .overview-card, .stack-look-picker')
          ) {
            event.preventDefault()
          }
        }}
      >
        <div className="overview-bar">
          <input
            ref={search}
            className="stack-search"
            type="text"
            role="combobox"
            aria-label="Search all stacks"
            aria-autocomplete="list"
            aria-expanded={shown.length > 0}
            aria-controls={`${id}-cards`}
            aria-activedescendant={target && cardId(target.stack)}
            placeholder={`Search ${counted(all.length, 'stack')} by name, page or topic`}
            spellCheck={false}
            autoComplete="off"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setSelected(null)
            }}
          />
          <button
            type="button"
            className="stack-action"
            aria-label="Open a new stack"
            title={`New stack (${hint('new')})`}
            onClick={() => {
              close()
                .then(() => api.stacks.create())
                .catch(report)
            }}
          >
            +
          </button>
        </div>
        <span className="visually-hidden" role="status">
          {searching ? `${counted(shown.length, 'stack')}, ${counted(pageCount, 'page')}` : ''}
        </span>
        {searching && shown.length === 0 && <p className="overview-empty">No matching stacks</p>}
        <ul id={`${id}-cards`} className="overview-cards">
          {shown.map(({ stack, pages }, n) => (
            <li
              key={stack.id}
              id={cardId(stack)}
              data-stack-id={stack.id}
              className={[
                'overview-card',
                stack.id === currentId && 'current',
                n === at && 'selected',
                drag?.id === stack.id && 'dragging',
                drag?.gap === n && 'drop-before',
                drag?.gap === n + 1 && n === shown.length - 1 && 'drop-after',
              ]
                .filter(Boolean)
                .join(' ')}
              aria-selected={n === at}
              draggable={canReorder && !stack.system && renaming === null}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', stack.name ? `@${stack.name}` : '')
                setDrag({ id: stack.id, gap: null })
              }}
              onDragOver={(event) => onDragOver(event, n)}
              onDrop={onDrop}
              onDragEnd={() => setDrag(null)}
              // Anything on the card that isn't a control of its own switches to the stack.
              onClick={(event) => {
                if ((event.target as Element).closest('button, input')) return
                if (event.shiftKey) openWindow(stack)
                else void choose(stack.id)
              }}
            >
              <div className="overview-head">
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
                  <span className="overview-title stack-rename">
                    <input
                      className="stack-rename-input"
                      aria-label={`New name for ${labelOf(stack)}`}
                      aria-describedby={`${id}-rename-note`}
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
                        if (event.key !== 'Enter' && event.key !== 'Escape') return
                        event.preventDefault()
                        event.stopPropagation()
                        endRename(event.key === 'Enter')
                      }}
                      onBlur={() => endRename(false, false)}
                    />
                    <span id={`${id}-rename-note`} className="overview-detail">
                      {renamePreview(renaming)
                        ? `Enter: ${renamePreview(renaming)} · Escape: cancel`
                        : 'Use letters or digits · Escape: cancel'}
                    </span>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="overview-title"
                    aria-current={stack.id === currentId ? 'true' : undefined}
                    title={stack.rootTitle}
                    onClick={(event) =>
                      event.shiftKey ? openWindow(stack) : void choose(stack.id)
                    }
                  >
                    <span className="overview-name">
                      <Highlight text={labelOf(stack)} query={query} />
                    </span>
                    <span className="overview-detail">
                      {stack.ownWindow && 'Own window · '}
                      {counted(stack.pages, 'page')} ·{' '}
                      <Highlight text={stack.rootTitle} query={query} />
                    </span>
                  </button>
                )}
                <AudioButton stack={stack} label={labelOf(stack)} />
                {!stack.system && renaming?.id !== stack.id && (
                  <button
                    type="button"
                    className="stack-action overview-more"
                    aria-label={`Rename ${labelOf(stack)}`}
                    title="Rename (F2)"
                    onClick={() => startRename(stack)}
                  >
                    ✎
                  </button>
                )}
                {!stack.system && !stack.ownWindow && stack.pages > 0 && (
                  <button
                    type="button"
                    className="stack-action overview-more"
                    aria-label={`Open ${labelOf(stack)} in a new window`}
                    title="Open in a new window (Shift+Enter)"
                    onClick={() => openWindow(stack)}
                  >
                    <WindowIcon />
                  </button>
                )}
                <button
                  type="button"
                  className="stack-action overview-more"
                  aria-label={`Close ${labelOf(stack)}`}
                  title="Close stack"
                  onClick={() => closeStack(stack)}
                >
                  ×
                </button>
              </div>
              {pages.length > 0 && (
                <FoundPages
                  stack={stack}
                  found={pages}
                  pages={pagesOf.get(stack.id)}
                  query={query}
                  onPick={(page) => void choose(stack.id, page)}
                />
              )}
              <CardPicture stack={stack} />
            </li>
          ))}
        </ul>
        <p className="overview-hint">
          {searching
            ? 'Tab or arrows: choose · Enter: switch · Ctrl+Enter: open the first page found · Esc: close'
            : 'Tab or arrows: choose · Enter: switch · Shift+Enter: new window · F2: rename · Del: close stack · Alt+↑ ↓: move · Esc: close'}
        </p>
        {styling && styled && (
          <LookPicker
            key={styled.id}
            stack={styled}
            label={labelOf(styled)}
            left={styling.left}
            top={styling.top}
            onChange={(look) => api.stacks.setLook(styled.id, look).catch(report)}
            onClose={(refocus) => {
              setStyling(null)
              if (refocus) focusSearch()
            }}
          />
        )}
      </div>
    </>
  )
}

/** The first pages of a card's stack that match the search; a click opens one. */
function FoundPages({
  stack,
  found,
  pages,
  query,
  onPick,
}: {
  stack: StackSummary
  found: StackHit['pages']
  pages: Map<number, IndexedPage> | undefined
  query: string
  onPick: (pageId: number) => void
}) {
  return (
    <ul className="overview-pages" aria-label={`Matching pages of ${labelOf(stack)}`}>
      {found.slice(0, MAX_LISTED).map(({ id, byTopic }) => {
        const page = pages?.get(id)
        return (
          page && (
            <li key={id}>
              <button
                type="button"
                className="overview-page"
                title={page.url}
                onClick={() => onPick(id)}
              >
                <span>
                  <Highlight text={page.title || page.url} query={query} />
                </span>
                {byTopic && (
                  <span className="overview-detail">
                    <Highlight text={topicExcerpt(page.topics, query)} query={query} />
                  </span>
                )}
              </button>
            </li>
          )
        )
      })}
      {found.length > MAX_LISTED && (
        <li className="overview-detail">{counted(found.length - MAX_LISTED, 'more page')}</li>
      )}
    </ul>
  )
}
