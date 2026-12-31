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
import type { IndexedPage, IndexedStack, StackFolder, StacksState, StackSummary } from '../ipc'
import {
  cleanFolderName,
  folderPath,
  foldersIn,
  freeFolderName,
  isInside,
  NEW_FOLDER,
} from '../shared/folders'
import {
  prepareStacks,
  queryWords,
  searchFolders,
  searchStacks,
  topicExcerpt,
  type StackHit,
} from '../shared/search'
import { FolderCard, FolderIcon, FolderPath, insideOf, openLabel } from './FolderCard'
import { LookPicker } from './LookPicker'
import {
  AudioButton,
  counted,
  Highlight,
  hint,
  labelOf,
  namePreview,
  useLive,
  WindowIcon,
} from './parts'
import { StackBadge } from './StackBadge'
import { useNear } from './useNear'

/** Matching pages a card lists. */
const MAX_LISTED = 3

const report = (reason: unknown) => console.error(reason)

/** A card of the overview. */
type Item =
  | { kind: 'folder'; id: string; folder: StackFolder }
  | { kind: 'stack'; id: string; stack: StackSummary; pages: StackHit['pages'] }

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
      {picture ? <img src={picture} alt="" draggable={false} /> : <StackBadge {...stack} />}
    </span>
  )
}

/**
 * All stacks as cards over the whole window, to switch between them. Ctrl+Tab opens it on the
 * stack used before the current one and, pressed again, goes on to older ones; it stays open when
 * the keys go up, until a stack is chosen or Escape is pressed. The window shows through it. Typing searches the stacks' names and
 * their pages' titles, addresses and topics. The page view would cover it, so main hides that
 * while it is open (`overviewShown`). Every window has one; `ownWindow`: a stack's own window.
 */
export function StackOverview({ ownWindow = false }: { ownWindow?: boolean }) {
  const api = window.antimony
  const stacks = useLive<StacksState>(api.stacks.state, api.stacks.onChanged)
  const agent = useLive<AgentState>(api.agent.state, api.agent.onStateChanged)
  const running = agent !== null && agent.status !== 'idle'
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState<IndexedStack[]>([])
  /** The highlighted stack; Enter switches to it. */
  const [selected, setSelected] = useState<string | null>(null)
  /**
   * The cards being dragged, and where they would go: into a folder (null: the top level), or a
   * stack into a gap (0 = before the first card).
   */
  const [drag, setDrag] = useState<{
    ids: string[]
    gap: number | null
    into?: string | null
  } | null>(null)
  /** The folder shown in the folder view; null: the top level. */
  const [place, setPlace] = useState<string | null>(null)
  /** The view chosen here, before main has stored it. */
  const [chosenView, setChosenView] = useState<boolean | null>(null)
  /** Marked cards move, and go into a new folder, together. */
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set())
  /** Cards cut with Ctrl+X, to be put where Ctrl+V is pressed. */
  const [cut, setCut] = useState<string[] | null>(null)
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
  const folders = useMemo(() => stacks?.folders ?? [], [stacks])
  const byFolder = chosenView ?? stacks?.folderView === true
  // A folder removed meanwhile shows the top level.
  const here = byFolder && folders.some((folder) => folder.id === place) ? place : null
  const folderLabel = useCallback(
    (folderId: string | null | undefined) =>
      folderPath(folders, folderId)
        .map((folder) => folder.name)
        .join(' › '),
    [folders],
  )
  const currentId = stacks?.current?.id ?? null
  const searching = queryWords(query).length > 0

  // Everything a search compares is prepared here, once per opening, not on each key press.
  const pagesOf = useMemo(
    () => new Map(index.map((stack) => [stack.id, new Map(stack.pages.map((p) => [p.id, p]))])),
    [index],
  )
  const prepared = useMemo(() => {
    const pages = new Map(index.map((stack) => [stack.id, stack.pages]))
    return prepareStacks(
      all.map((stack) => ({
        ...stack,
        folder: folderLabel(stack.folderId),
        pages: pages.get(stack.id) ?? [],
      })),
    )
  }, [all, index, folderLabel])
  const hits = useMemo(
    // `@name`, as typed in the prompt, finds the name too.
    () => searchStacks(prepared, query.replace(/(^|\s)@/g, '$1')),
    [prepared, query],
  )
  const shown = useMemo((): Item[] => {
    const folderItem = (folder: StackFolder): Item => ({ kind: 'folder', id: folder.id, folder })
    const stackItem = (stack: StackSummary, pages: StackHit['pages'] = []): Item => ({
      kind: 'stack',
      id: stack.id,
      stack,
      pages,
    })
    if (!searching) {
      if (!byFolder) return all.map((stack) => stackItem(stack))
      return [
        ...foldersIn(folders, here).map(folderItem),
        ...all.filter((s) => (s.folderId ?? null) === here).map((stack) => stackItem(stack)),
      ]
    }
    // A search looks everywhere, in either view.
    const byId = new Map(all.map((stack) => [stack.id, stack]))
    return [
      ...searchFolders(folders, query).map(folderItem),
      ...hits.flatMap((hit) => {
        const stack = byId.get(hit.id)
        return stack ? [stackItem(stack, hit.pages)] : []
      }),
    ]
  }, [all, folders, here, byFolder, hits, searching, query])
  // A search starts at its best match; a closed stack hands the highlight to the first one.
  const at = Math.max(
    0,
    shown.findIndex((item) => item.id === selected),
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
    setMarked(new Set())
    setCut(null)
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
    // A stack in another window: that window has the keyboard now, not the page behind.
    if (all.find((stack) => stack.id === stackId)?.otherWindow) close().catch(report)
    else leave()
  }
  /** Moving it to a window of its own would change nothing. */
  const hasWindow = (stack: StackSummary) =>
    stack.otherWindow || (ownWindow && stack.id === currentId)
  const openWindow = (stack: StackSummary) => {
    if (running || stack.system) return
    if (hasWindow(stack)) return void choose(stack.id)
    // The page shows again first; the new window then takes the keyboard.
    close()
      .then(() => api.stacks.openWindow(stack.id))
      .catch(report)
  }

  /** Highlights a stack, showing the folder it is in. */
  const highlight = (stackId: string | null) => {
    setSelected(stackId)
    if (!searching) setPlace(all.find((stack) => stack.id === stackId)?.folderId ?? null)
  }
  const openFolder = (folder: StackFolder) => {
    if (running || insideOf(folder, folders, all).windows === 0) return
    // The page shows again first; the first of the new windows then takes the keyboard.
    close()
      .then(() => api.stacks.openFolder(folder.id))
      .catch(report)
  }

  const step = (by: 1 | -1) => {
    // In a search through its results, else like Ctrl+Tab always did: last used first.
    const order = searching
      ? shown.map((item) => item.id)
      : (recent.current ?? stacks?.recent ?? [])
    if (order.length === 0) return
    const from = open ? Math.max(0, order.indexOf(target?.id ?? '')) : 0
    highlight(order[(from + by + order.length) % order.length]!)
  }
  const show = (by: 1 | -1 | 0) => {
    if (running) return
    if (by !== 0) step(by)
    else if (!open) highlight(currentId)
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
  /** The place among all stacks of a stack or gap shown, for the order they all share. */
  const placeOfGap = (gap: number) => {
    const [before, after] = [shown[gap], shown[gap - 1]]
    if (before?.kind === 'stack') return all.indexOf(before.stack)
    return after?.kind === 'stack' ? all.indexOf(after.stack) + 1 : null
  }
  /** What of `ids` can go into the folder: not a folder into itself, nor what is there already. */
  const movable = (ids: string[], folderId: string | null) => ({
    stackIds: all
      .filter((s) => ids.includes(s.id) && !s.system && (s.folderId ?? null) !== folderId)
      .map((s) => s.id),
    folderIds: folders
      .filter(
        (f) => ids.includes(f.id) && f.parentId !== folderId && !isInside(folders, folderId, f.id),
      )
      .map((f) => f.id),
  })
  const moveInto = (ids: string[], folderId: string | null) => {
    const items = movable(ids, folderId)
    setMarked(new Set())
    setCut(null)
    if (items.stackIds.length + items.folderIds.length === 0) return
    api.stacks.moveToFolder(items, folderId).catch(report)
  }
  const onDragInto = (event: DragEvent, folderId: string | null) => {
    if (!drag) return
    const items = movable(drag.ids, folderId)
    if (items.stackIds.length + items.folderIds.length === 0) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    if (drag.into !== folderId) setDrag({ ids: drag.ids, gap: null, into: folderId })
  }
  const onDragOver = (event: DragEvent<HTMLLIElement>, n: number) => {
    const over = shown[n]
    if (over?.kind === 'folder') return onDragInto(event, over.folder.id)
    // Only a single stack has a place in the order.
    if (!drag || drag.ids.length > 1 || !all.some((stack) => stack.id === drag.ids[0])) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const rect = event.currentTarget.getBoundingClientRect()
    const gap = event.clientX < rect.left + rect.width / 2 ? n : n + 1
    if (gap !== drag.gap) setDrag({ ids: drag.ids, gap })
  }
  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    const from = all.findIndex((stack) => stack.id === drag?.ids[0])
    const gap = drag && drag.gap !== null ? placeOfGap(drag.gap) : null
    if (drag?.into !== undefined) moveInto(drag.ids, drag.into)
    else if (gap !== null && from >= 0) {
      move(all[from]!, from, Math.max(pinned, gap > from ? gap - 1 : gap))
    }
    setDrag(null)
  }

  const startRename = (stack: StackSummary) => {
    if (running || stack.system) return
    setSelected(stack.id)
    setRenaming({ id: stack.id, text: stack.name })
  }
  const renameFolder = (folder: StackFolder) => {
    if (running) return
    setSelected(folder.id)
    setRenaming({ id: folder.id, text: folder.name })
  }
  const endRename = (save: boolean, refocus = true) => {
    if (!renaming) return
    setRenaming(null)
    if (save && renamePreview(renaming)) {
      const isFolder = folders.some((folder) => folder.id === renaming.id)
      const rename = isFolder ? api.stacks.renameFolder : api.stacks.rename
      rename(renaming.id, renaming.text).catch(report)
    }
    if (refocus) focusSearch()
  }
  /**
   * The name the typed text would give: a stack's slugged, -2… when another stack has it; a
   * folder's as typed, (2)… when another folder beside it has it.
   */
  const renamePreview = (edit: { id: string; text: string }) => {
    const folder = folders.find((candidate) => candidate.id === edit.id)
    if (folder) {
      const name = cleanFolderName(edit.text)
      return name && freeFolderName(folders, name, folder.parentId, folder.id)
    }
    return namePreview(edit.text, edit.id, all)
  }
  const toggleLook = (event: ReactMouseEvent<HTMLButtonElement>, stack: StackSummary) => {
    if (styling?.id === stack.id) return setStyling(null)
    const { left, bottom } = event.currentTarget.getBoundingClientRect()
    setStyling({ id: stack.id, left, top: bottom + 2 })
  }
  const styled = styling && all.find((stack) => stack.id === styling.id)

  /** Before a card goes: the highlight moves to the next one, not back to the first. */
  const passHighlight = (gone: string) => {
    if (gone === target?.id) setSelected((shown[at + 1] ?? shown[at - 1])?.id ?? null)
  }
  const closeStack = (stack: StackSummary) => {
    passHighlight(stack.id)
    api.stacks.close(stack.id).catch(report).then(focusSearch, report)
  }

  const removeFolder = (folder: StackFolder) => {
    passHighlight(folder.id)
    api.stacks.removeFolder(folder.id).catch(report).then(focusSearch, report)
  }

  const setView = (folderView: boolean) => {
    if (folderView === byFolder) return
    setChosenView(folderView)
    api.stacks.setFolderView(folderView).catch(report)
  }
  const goInto = (folderId: string | null, highlighted: string | null = null) => {
    setView(true)
    setPlace(folderId)
    setQuery('')
    setSelected(highlighted)
    focusSearch()
  }
  const toggleMark = (item: Item) => {
    if (item.kind === 'stack' && item.stack.system) return
    const next = new Set(marked)
    if (!next.delete(item.id)) next.add(item.id)
    setMarked(next)
    setSelected(item.id)
  }
  /** Makes a folder here, with the marked cards in it, and asks for its name. */
  const newFolder = async () => {
    if (running) return
    const ids = [...marked]
    try {
      const folderId = await api.stacks.createFolder(NEW_FOLDER, here)
      const items = movable(ids, folderId)
      if (ids.length > 0) await api.stacks.moveToFolder(items, folderId)
      setMarked(new Set())
      goInto(here, folderId)
      setRenaming({ id: folderId, text: NEW_FOLDER })
    } catch (reason) {
      report(reason)
    }
  }

  /** Cards per row, as laid out now. */
  const columns = () => {
    const cards = Array.from(box.current?.querySelectorAll<HTMLElement>('.overview-card') ?? [])
    const below = cards.findIndex((card) => card.offsetTop > cards[0]!.offsetTop)
    return below === -1 ? cards.length : below
  }
  const select = (n: number) => {
    const next = shown[Math.max(0, Math.min(n, shown.length - 1))]
    if (next) setSelected(next.id)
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
    const held = (event.ctrlKey || event.metaKey) && !event.altKey
    const letter = event.key.toLowerCase()
    if (held && event.shiftKey && letter === 'n') {
      consume()
      if (!event.repeat) void newFolder()
      return
    }
    if (held && !event.shiftKey && event.key === ' ' && target) {
      consume()
      toggleMark(target)
      return
    }
    // With text in the search they cut and paste that.
    if (held && !event.shiftKey && !query && letter === 'x' && target) {
      consume()
      setCut(marked.size > 0 ? [...marked] : [target.id])
      return
    }
    if (held && !event.shiftKey && !query && letter === 'v' && cut && byFolder) {
      consume()
      moveInto(cut, here)
      return
    }
    if (event.key === 'Backspace' && !query && here !== null) {
      consume()
      if (!event.repeat) goInto(folderPath(folders, here).at(-2)?.id ?? null, here)
      return
    }
    const plain = !event.ctrlKey && !event.metaKey && !event.shiftKey
    const arrow = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[event.key]
    const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown'
    if (arrow !== undefined && plain && target) {
      consume()
      if (event.altKey) {
        const beside = shown[at + arrow]
        if (vertical && target.kind === 'stack' && beside?.kind === 'stack') {
          move(target.stack, all.indexOf(target.stack), all.indexOf(beside.stack))
        }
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
      if (target.kind === 'stack') startRename(target.stack)
      else renameFolder(target.folder)
    } else if (event.key === 'Delete' && plain && !event.altKey && !query && target) {
      // The × of a card is out of Tab's reach. While searching, Delete edits the text.
      consume()
      if (event.repeat) return
      if (target.kind === 'stack') closeStack(target.stack)
      else removeFolder(target.folder)
    } else if (event.key === 'Enter' && element === search.current) {
      consume()
      if (!target) return
      if (target.kind === 'folder') {
        return event.shiftKey ? openFolder(target.folder) : goInto(target.folder.id)
      }
      if (event.shiftKey) return openWindow(target.stack)
      const page = event.ctrlKey || event.metaKey ? target.pages[0]?.id : undefined
      void choose(target.stack.id, page)
    }
  }

  const found = shown.flatMap((item) => (item.kind === 'stack' ? [item] : []))
  const pageCount = found.reduce((sum, { pages }) => sum + pages.length, 0)
  const cardId = (item: Item) => `${id}-${item.id}`
  const folderHere = folders.find((folder) => folder.id === here)
  const insideHere = folderHere && insideOf(folderHere, folders, all)
  const renameField = (label: string) =>
    renaming && (
      <RenameField
        label={label}
        noteId={`${id}-rename-note`}
        text={renaming.text}
        preview={renamePreview(renaming)}
        onChange={(text) => setRenaming({ ...renaming, text })}
        onEnd={endRename}
      />
    )
  const holdsCurrent = (folder: StackFolder) =>
    isInside(folders, all.find((stack) => stack.id === currentId)?.folderId, folder.id)
  const picture = (stack: StackSummary) => <CardPicture key={stack.id} stack={stack} />

  return (
    <>
      {/* Another stack's page took its place (the current one was closed here): not this picture. */}
      {behind && <PagePicture picture={behind.stackId === currentId ? behind.picture : null} />}
      <div
        ref={box}
        className={behind ? 'stack-overview' : 'stack-overview opening'}
        role="dialog"
        aria-modal="true"
        aria-label="All tabs"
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
            aria-label="Search all tabs"
            aria-autocomplete="list"
            aria-expanded={shown.length > 0}
            aria-controls={`${id}-cards`}
            aria-activedescendant={target && cardId(target)}
            placeholder={`Search ${counted(all.length, 'tab')} by name, page or topic`}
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
            className="overview-choice"
            aria-pressed={byFolder}
            title={byFolder ? 'Show all tabs at once' : 'Show the tabs by folder'}
            onClick={() => {
              setView(!byFolder)
              highlight(target?.kind === 'stack' ? target.id : currentId)
              focusSearch()
            }}
          >
            <FolderIcon />
            Folders
          </button>
          <button
            type="button"
            className="overview-choice"
            title={
              marked.size > 0
                ? 'Put the marked ones into a new folder (Ctrl+Shift+N)'
                : 'Make a folder (Ctrl+Shift+N); Ctrl+click marks what to put into it'
            }
            onClick={() => void newFolder()}
          >
            <FolderIcon plus />
            {marked.size > 0 ? `Group ${marked.size}` : 'New folder'}
          </button>
          <button
            type="button"
            className="stack-action"
            aria-label="Open a new tab"
            title={`New tab (${hint('new')})`}
            onClick={() => {
              close()
                .then(() => (here === null ? api.stacks.create() : api.stacks.create(here)))
                .catch(report)
            }}
          >
            +
          </button>
        </div>
        <span className="visually-hidden" role="status">
          {searching ? `${counted(found.length, 'tab')}, ${counted(pageCount, 'page')}` : ''}
        </span>
        {byFolder && !searching && (
          <div className="overview-where">
            <FolderPath
              folders={folders}
              here={here}
              target={drag?.into}
              onGo={goInto}
              onDragOver={onDragInto}
              onDrop={onDrop}
            />
            {folderHere && insideHere && insideHere.windows > 0 && (
              <button
                type="button"
                className="overview-choice"
                title="Each in a window of its own, sharing the screen"
                onClick={() => openFolder(folderHere)}
              >
                <WindowIcon />
                {openLabel(insideHere)}
              </button>
            )}
          </div>
        )}
        {shown.length === 0 && (searching || folderHere) && (
          <p className="overview-empty">
            {searching ? 'No matching tabs' : 'This folder is empty'}
          </p>
        )}
        <ul id={`${id}-cards`} className="overview-cards">
          {shown.map((item, n) => {
            const { id: itemId } = item
            const card = {
              id: cardId(item),
              className: [
                'overview-card',
                item.kind === 'folder' && 'folder',
                (item.kind === 'folder' ? holdsCurrent(item.folder) : itemId === currentId) &&
                  'current',
                n === at && 'selected',
                marked.has(itemId) && 'marked',
                (drag?.ids.includes(itemId) || cut?.includes(itemId)) && 'dragging',
                drag?.into === itemId && 'drop-into',
                drag?.gap === n && 'drop-before',
                drag?.gap === n + 1 && n === shown.length - 1 && 'drop-after',
              ]
                .filter(Boolean)
                .join(' '),
              'aria-selected': n === at,
              onDragOver: (event: DragEvent<HTMLLIElement>) => onDragOver(event, n),
              onDrop,
              onDragEnd: () => setDrag(null),
              // Before the buttons on the card: with Ctrl a click anywhere marks it.
              onClickCapture: (event: ReactMouseEvent) => {
                if (!event.ctrlKey && !event.metaKey) return
                event.preventDefault()
                event.stopPropagation()
                toggleMark(item)
                focusSearch()
              },
            }
            const dragStart = (event: DragEvent, text: string) => {
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('text/plain', text)
              setDrag({ ids: marked.has(itemId) ? [...marked] : [itemId], gap: null })
            }
            if (item.kind === 'folder') {
              const { folder } = item
              return (
                <li
                  key={itemId}
                  data-folder-id={itemId}
                  {...card}
                  draggable={canReorder && renaming === null}
                  onDragStart={(event) => dragStart(event, folder.name)}
                  onClick={(event) => {
                    if ((event.target as Element).closest('button, input')) return
                    if (event.shiftKey) openFolder(folder)
                    else goInto(itemId)
                  }}
                >
                  <FolderCard
                    folder={folder}
                    folders={folders}
                    stacks={all}
                    query={query}
                    title={renaming?.id === itemId && renameField(folder.name)}
                    picture={picture}
                    onOpen={() => goInto(itemId)}
                    onWindows={() => openFolder(folder)}
                    onRename={() => renameFolder(folder)}
                    onRemove={() => removeFolder(folder)}
                  />
                </li>
              )
            }
            const { stack, pages } = item
            return (
              <li
                key={stack.id}
                data-stack-id={stack.id}
                {...card}
                draggable={canReorder && !stack.system && renaming === null}
                onDragStart={(event) => dragStart(event, stack.name ? `@${stack.name}` : '')}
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
                      <StackBadge {...stack} />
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
                      <StackBadge {...stack} />
                    </button>
                  )}
                  {renaming?.id === stack.id ? (
                    renameField(labelOf(stack))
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
                        {stack.otherWindow && 'In another window · '}
                        {stack.folderId && (searching || !byFolder) && (
                          <>
                            <Highlight text={folderLabel(stack.folderId)} query={query} /> ·{' '}
                          </>
                        )}
                        {stack.script ? 'Made by AI' : counted(stack.pages, 'page')} ·{' '}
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
                  {!stack.system && !hasWindow(stack) && stack.pages > 0 && (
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
                    title="Close tab"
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
            )
          })}
        </ul>
        <p className="overview-hint">
          {searching
            ? 'Tab key or arrows: choose · Enter: switch · Ctrl+Enter: open the first page found · Esc: close'
            : target?.kind === 'folder'
              ? 'Enter: open folder · Shift+Enter: its tabs side by side in windows · Ctrl+X, Ctrl+V: move · F2: rename · Del: remove folder, keep its tabs · Esc: close'
              : `Tab key or arrows: choose · Enter: switch · Shift+Enter: new window · Ctrl+Space: mark · ${byFolder ? 'Ctrl+X, Ctrl+V: move to a folder · Backspace: folder above · ' : ''}F2: rename · Del: close tab · Alt+↑ ↓: move · Esc: close`}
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

/** A card's name being edited. */
function RenameField({
  label,
  noteId,
  text,
  preview,
  onChange,
  onEnd,
}: {
  label: string
  noteId: string
  text: string
  /** The name it would get; '' if the text can't be one. */
  preview: string
  onChange: (text: string) => void
  onEnd: (save: boolean, refocus?: boolean) => void
}) {
  return (
    <span className="overview-title stack-rename">
      <input
        className="stack-rename-input"
        aria-label={`New name for ${label}`}
        aria-describedby={noteId}
        value={text}
        spellCheck={false}
        autoComplete="off"
        // Takes focus with the name selected, ready to be typed over.
        ref={(input) => {
          if (input && document.activeElement !== input) {
            input.focus()
            input.select()
          }
        }}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          onEnd(event.key === 'Enter')
        }}
        onBlur={() => onEnd(false, false)}
      />
      <span id={noteId} className="overview-detail">
        {preview ? `Enter: ${preview} · Escape: cancel` : 'Use letters or digits · Escape: cancel'}
      </span>
    </span>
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
