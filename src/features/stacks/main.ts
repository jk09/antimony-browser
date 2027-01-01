import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { app, screen } from 'electron'
import type { BrowserWindow, WebContents } from 'electron'
import type { ExtraWindow, MainContext } from '../../app/main/features'
import { openOrSetAside } from '../../app/main/damaged-files'
import { providePageOverlay } from '../../app/main/page-overlay'
import { createJsonStore } from '../../app/main/json-store'
import { browserLanguage } from '../../app/main/language'
import { complete, onRunStart, provideStacks, type StackInfo } from '../agent/main'
import {
  onHistoryCleared,
  onPageDeleted,
  onPageMoved,
  pageKey,
  pagePicture,
  pageTopics,
} from '../history/main'
import {
  getPage,
  getTabs,
  onPageEvent,
  setHistoryResolver,
  type PageEvent,
  type Guest,
  type WindowArea,
} from '../navigation/main'
import { channels as promptChannels } from '../prompt/ipc'
import {
  channels,
  DEFAULT_HOME,
  EDITOR_POPUP,
  MAX_STACK_QUERY,
  SCRIPT_NODE,
  SEARCH_POPUP,
  SYSTEM_STACK,
  MAX_SUMMARIZED_STACKS,
  type ClosedBranch,
  type ImportedStack,
  type ImportedStacks,
  type IndexedStack,
  type PageSound,
  type Stack,
  type StackAudio,
  type StackFolder,
  type StackCommand,
  type StackCover,
  type StackNode,
  type StackPages,
  type SavedRun,
  type StackRow,
  type StacksState,
  type StackSummary,
  type SystemPageId,
} from './ipc'
import {
  badgeLook,
  giveLook,
  iconNode,
  isStackColor,
  isStackIcon,
  SiteIcons,
  type LookedStack,
} from './shared/look'
import { StackArchive } from './main/archive'
import { StackFolders } from './main/folders'
import { parseStackSummaries, stackSummaryPrompt, stackSummarySystem } from './main/summarize'
import { reopenNode, stackFromRecord } from './shared/recorded'
import {
  isHeldRepeat,
  OVERVIEW_SHORTCUT,
  overviewKeyFor,
  pageStepFor,
  pageStepKeys,
  stackCommandFor,
} from './shared/keys'
import { folderAt, isInside, pathName, splitPath } from './shared/folders'
import { addressOf, mostlyKnown, stackFromImport } from './shared/imported'
import {
  isSystemPage,
  SYSTEM_TITLE,
  SystemStack,
  systemNodeId,
  systemPageAt,
} from './shared/system'
import { tiles, windowsThatFit, withBorder, type Box } from './shared/tiles'
import { parseStoredStacks, STACKS_FILE_VERSION, type StoredStacks } from './shared/stored'
import {
  backTarget,
  branchOf,
  deriveName,
  forwardTarget,
  MAX_STACKS,
  navigated,
  newStack,
  nodeCount,
  outgrowSearch,
  outline,
  pageOutline,
  pageRefs,
  prune,
  removeBranch,
  removeNode,
  restoreBranch,
  rows as pageRows,
  setTitle,
  slug,
  trimToActive,
  uniqueName,
} from './shared/tree'

const PUBLISH_DELAY_MS = 16
/** The page's picture behind the overview: blurred there, so it needn't be sharp. */
const COVER_WIDTH = 1280
const COVER_TIMEOUT_MS = 300
const MAX_HOME_LENGTH = 2048
/** Pictures on a square of the stack history. */
const MAX_COVERS = 4
/** Stacks summarised with one model request. */
const SUMMARY_BATCH = 20
const SUMMARY_TIMEOUT_MS = 90_000
/** The spare tab is prepared this long after the page it follows, so it doesn't compete with it. */
const SPARE_DELAY_MS = 1000
/** An older spare is replaced: the search page it shows may be stale. */
const SPARE_MAX_AGE_MS = 15 * 60_000

/** An http(s) URL the home page may be, or null. */
function parseHome(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > MAX_HOME_LENGTH) return null
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

let stackImporter: ((groups: ImportedStack[]) => ImportedStacks) | null = null

/**
 * Adds a stack per group of related pages read from another browser's export (for the import
 * feature): unopened, last used at the group's last visit, never the current stack. Groups with
 * fewer than two pages, groups mostly in an earlier import, and those that don't fit under the
 * 50-stack limit are skipped. Throws before stacks is registered.
 */
export function importStacks(groups: ImportedStack[]): ImportedStacks {
  if (!stackImporter) throw new Error('Tabs are not available.')
  return stackImporter(groups)
}

/** Tabs that show the result of a script, for the scripts feature. */
export interface ScriptTabs {
  /**
   * Shows a guest in the browser window: in the tab `replace` (an id this returned) if that is still
   * open, else in a new one named after its title. Returns the tab's id. With `saved` the tab comes
   * back after a restart and asks for the result (`provideScriptWaker`) when it is switched to.
   */
  show(guest: Guest, replace?: string, saved?: SavedRun): string
  /** The script of an open result was saved as a macro, or that macro was deleted. */
  setSaved(id: string, saved: SavedRun | null): void
  /** Closes the tab, if it is still open. */
  close(id: string): void
  /** Opens an address in a new tab and shows it, unless it is to stay behind the shown one. */
  open(url: string, background?: boolean): void
}

let scriptTabs: ScriptTabs | null = null
let wakeScript: (id: string, title: string, saved: SavedRun) => void = () => {}

/** Who makes the result of a saved script again, in the tab `id`; called by the scripts feature. */
export function provideScriptWaker(wake: typeof wakeScript): void {
  wakeScript = wake
}

/** The tabs for results of scripts; null until stacks is registered. */
export function getScriptTabs(): ScriptTabs | null {
  return scriptTabs
}

/** A script's tab has a row for its result, so it is listed, closed and switched to like others. */
const rows = (stack: Stack): StackRow[] =>
  stack.script
    ? [
        {
          id: SCRIPT_NODE,
          url: 'Made by a script',
          title: stack.script.title,
          depth: 0,
          last: true,
        },
      ]
    : pageRows(stack)
const activeOf = (stack: Stack) => (stack.script ? SCRIPT_NODE : stack.activeId)

let systemPageFocus: (() => boolean) | null = null

/** Gives the browser's own page the keyboard if one is shown (prompt's `focusPage`); else false. */
export function focusSystemPage(): boolean {
  return systemPageFocus?.() ?? false
}

/** What the chrome UI of every window may draw over its page. */
const popups = [
  { name: SEARCH_POPUP, place: channels.placeSearch },
  { name: EDITOR_POPUP, place: channels.placeEditor },
]

export function register({
  window,
  browsingSession,
  ipc,
  everyWindow,
  fileMenu,
  openWindow,
}: MainContext): void {
  const tabs = getTabs()
  if (!tabs) throw new Error('stacks needs navigation to be registered first')

  const store = createJsonStore(join(app.getPath('userData'), 'stacks.json'), {
    parse: parseStoredStacks,
    fallback: (): StoredStacks => ({
      version: STACKS_FILE_VERSION,
      current: null,
      stacks: [],
      home: DEFAULT_HOME,
    }),
  })
  const archive = openOrSetAside(
    join(app.getPath('userData'), 'stack-history.sqlite'),
    (file) => new StackArchive(file, pageKey),
  )
  app.on('will-quit', () => {
    store.flush()
    archive.close()
  })
  /** Records in the stack history; a failure (a full disk, say) must not stop browsing. */
  const record = (write: () => void) => {
    // Pages can still report something while the app quits.
    if (!archive.isOpen) return
    try {
      write()
    } catch (error) {
      console.error('Could not write the tab history', error)
    }
  }

  const stored = store.get().stacks
  // Stacks from before colours get theirs here, in order, so neighbours differ.
  const stacks = new Map<string, LookedStack>(
    stored.map((stack) => [stack.id, giveLook(stack, stored)]),
  )
  const siteIcons = new SiteIcons(stored)
  let currentId: string | null = store.get().current
  let home: string | null = store.get().home
  let breadcrumbs = store.get().breadcrumbs ?? false
  let folderView = store.get().folderView ?? false
  const folders = new StackFolders(store.get().folders ?? [])
  const tabOfStack = new Map<string, number>()
  const stackOfTab = new Map<number, string>()
  /** The node a navigation was started from, per stack, until it commits or fails. */
  const targets = new Map<string, number>()

  const byName = (name: string) => [...stacks.values()].find((stack) => stack.name === name)
  /** The stacks in the user's order: the map's order, which is the order stacks.json stores. */
  const inOrder = () => [...stacks.values()]
  /** Puts `stack` at `index` of the order (0 = top; past the end = last). */
  const place = (stack: LookedStack, index: number) => {
    const others = inOrder().filter((s) => s !== stack)
    others.splice(Math.min(index, others.length), 0, stack)
    stacks.clear()
    for (const s of others) stacks.set(s.id, s)
  }
  const byRecentUse = () => [...stacks.values()].sort((a, b) => b.lastUsedAt - a.lastUsedAt)
  // Stacks in windows of their own (ADR 0033), by stack id. They are never the current one, which
  // is what the browser window shows.
  type OwnWindow = ExtraWindow & {
    area: WindowArea
    /** What it shows: links, its overview, assistant and prompt change that. Null once it is closing. */
    stack: LookedStack | null
    /** The ids of the stacks it showed before, the last one at the end: it goes back when one closes. */
    before: string[]
    /** Its overview of all stacks is open. */
    overview: boolean
  }
  const windows = new Map<string, OwnWindow>()
  /** The own window of a stack that this is, if it isn't the browser window. */
  const windowIn = (shown: BrowserWindow) =>
    [...windows.values()].find((own) => own.window === shown)
  const inOwnWindow = (stack: Stack) => windows.has(stack.id)
  /** The own window that shows the stack; null: the browser window, or none. */
  const shownIn = (stack: Stack) => windows.get(stack.id) ?? null
  /** Whether a window shows the stack; the browser window's may be behind one of its own pages. */
  const isShown = (stack: Stack) => inOwnWindow(stack) || stack.id === currentId
  /** Where the browser window goes when its stack leaves it. */
  const nextStack = () =>
    byRecentUse().find((s) => s.id !== currentId && !inOwnWindow(s) && !isAsleep(s))
  /** A saved script's tab after a restart: its result is made when the user switches to it. */
  const isAsleep = (stack: Stack) => stack.script !== undefined && !tabOfStack.has(stack.id)
  /** Has the result made again; the tab is shown (`scriptTabs.show`) once there is one. */
  const wake = ({ id, script }: Stack) => {
    if (script?.saved) wakeScript(id, script.title, script.saved)
  }
  const current = () => (currentId === null ? null : (stacks.get(currentId) ?? null))

  // The browser's own pages (history, skills…) have a stack of their own, kept apart from the
  // others: no tab, not stored, not in the stack history and unknown to the assistant.
  const system = new SystemStack()

  /** What the user's last close took with it, if that was more than one page. */
  let undo:
    | (ClosedBranch & {
        stack: LookedStack
        /** The closed pages; null when the stack's root, so the whole stack, was closed. */
        branch: StackNode[] | null
        /** The page the stack showed when it was closed. */
        activeId: number | null
        /** The stack's place in the order. */
        index: number
        /** The stack that opened because the last one was closed. */
        opened: string | null
        /** The stack's own window it was closed in; null: the browser window. */
        from: OwnWindow | null
      })
    | null = null
  let closes = 0
  /** The last close as the UI may offer to undo it: not once what it belongs to is gone or back. */
  const undoable = () => {
    if (!undo) return null
    const { stack, branch } = undo
    if (!branch) return stacks.has(stack.id) ? null : undo
    const possible = stack.nodes[branch[0]!.parentId!] !== undefined
    return possible && stacks.get(stack.id) === stack ? undo : null
  }

  const audioOf = (stack: Stack): StackAudio => {
    const tabId = tabOfStack.get(stack.id)
    const audio = tabId === undefined ? null : tabs.audio(tabId)
    if (audio?.muted) return 'muted'
    return audio?.audible ? 'playing' : null
  }

  /** The live tabs with a page: what can play. */
  const pageSounds = (): PageSound[] =>
    inOrder().flatMap((stack) => {
      const tabId = tabOfStack.get(stack.id)
      const audio = tabId === undefined ? null : tabs.audio(tabId)
      if (!audio || stack.activeId === null) return []
      const { audible, muted, kept } = audio
      // A page left behind may be the one that is heard.
      const page = stack.nodes[kept ?? stack.activeId] ?? stack.nodes[stack.activeId]!
      const { id: stackId, name } = stack
      return [{ stackId, name: name ?? '', title: page.title || page.url, audible, muted }]
    })
  /** Mutes or unmutes these stacks' pages; returns how many have one loaded. */
  const mutePages = (of: Iterable<Stack>, muted: boolean): number => {
    const live = [...of].flatMap((stack) =>
      stack.activeId === null ? [] : (tabOfStack.get(stack.id) ?? []),
    )
    live.forEach((tabId) => tabs.setMuted(tabId, muted))
    return live.length
  }

  const rootTitle = (stack: Stack) => {
    if (stack.script) return stack.script.title
    const node = iconNode(stack)
    return node ? node.title || node.url : ''
  }

  const systemPages = () => ({
    id: SYSTEM_STACK,
    name: SYSTEM_STACK,
    rows: system.rows(),
    activeId: system.active === null ? null : systemNodeId(system.active),
  })
  /** For the overview: what is shown comes first, also after a web page behind it was used by itself. */
  const recentIds = (shownId = currentId, systemShown = system.shown) => {
    // The one the window shows leads, also while a stack in another window is used.
    const ids = byRecentUse()
      .sort((a, b) => Number(b.id === shownId) - Number(a.id === shownId))
      .map((s) => s.id)
    if (system.size === 0) return ids
    const newer = [...stacks.values()].filter((s) => s.lastUsedAt >= system.lastUsedAt).length
    ids.splice(systemShown ? 0 : Math.max(newer, shownId === null ? 0 : 1), 0, SYSTEM_STACK)
    return ids
  }

  /** `from`: the stack's own window that is told; null: the browser window. */
  const summaryOf = (stack: LookedStack, from: OwnWindow | null): StackSummary => ({
    id: stack.id,
    name: stack.name ?? '',
    rootTitle: rootTitle(stack),
    pages: nodeCount(stack),
    audio: audioOf(stack),
    color: stack.color,
    ...badgeLook(stack, iconNode(stack)?.url ?? ''),
    ...(stack.script && { script: true as const }),
    // A script's result shows only in the browser window.
    ...(((from && stack.script) || (isShown(stack) && shownIn(stack) !== from)) && {
      otherWindow: true as const,
    }),
    ...(stack.folderId !== undefined && { folderId: stack.folderId }),
  })
  const currentOf = (stack: Stack) => ({
    id: stack.id,
    name: stack.name ?? '',
    rows: rows(stack),
    activeId: activeOf(stack),
  })
  /** The last close, for the window it is offered in: a stack's own, else the browser window (null). */
  const closedIn = (own: OwnWindow | null) => {
    const closed = undoable()
    if (!closed) return null
    // A closed stack's window may have closed with it.
    const from = closed.branch ? shownIn(closed.stack) : closed.from?.stack ? closed.from : null
    if (from !== own) return null
    return { closed: { id: closed.id, title: closed.title, children: closed.children } }
  }
  /** The card of the browser's own pages, for the overview; they show in the browser window. */
  const systemSummary = (from: OwnWindow | null): StackSummary[] =>
    system.size === 0
      ? []
      : [
          {
            id: SYSTEM_STACK,
            name: SYSTEM_STACK,
            rootTitle: SYSTEM_TITLE,
            pages: system.size,
            audio: null,
            color: 'blue',
            letter: '',
            system: true,
            ...(from && { otherWindow: true as const }),
          },
        ]
  /** What every window is told the same way; `from` as for `summaryOf`. */
  const sharedState = (from: OwnWindow | null) => ({
    // On top, so it isn't lost below the user's stacks.
    stacks: [...systemSummary(from), ...inOrder().map((stack) => summaryOf(stack, from))],
    ...closedIn(from),
    ...(breadcrumbs && { breadcrumbs }),
    ...storedFolders(),
  })
  /** What a stack's own window shows; its prompt and its overview name the other stacks. */
  const windowState = (own: OwnWindow, stack: LookedStack): StacksState => ({
    current: currentOf(stack),
    recent: recentIds(stack.id, false),
    ...sharedState(own),
  })

  const state = (): StacksState => {
    const stack = current()
    return {
      current: system.shown ? systemPages() : stack && currentOf(stack),
      recent: recentIds(),
      ...sharedState(null),
    }
  }

  const storedFolders = () => {
    const all = folders.list()
    return { ...(all.length > 0 && { folders: all }), ...(folderView && { folderView }) }
  }

  let systemSent = JSON.stringify(system.state())
  let soundSent = '[]'
  let timer: ReturnType<typeof setTimeout> | null = null
  const publishNow = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
    const own = system.state()
    if (JSON.stringify(own) !== systemSent) ipc.send(channels.systemChanged, own)
    systemSent = JSON.stringify(own)
    ipc.send(channels.stateChanged, state())
    for (const own of windows.values()) {
      if (own.stack) own.ipc.send(channels.stateChanged, windowState(own, own.stack))
    }
    const sounds = pageSounds()
    if (JSON.stringify(sounds) === soundSent) return
    soundSent = JSON.stringify(sounds)
    ipc.send(channels.soundChanged, sounds)
    for (const own of windows.values()) own.ipc.send(channels.soundChanged, sounds)
  }
  const publish = () => {
    timer ??= setTimeout(publishNow, PUBLISH_DELAY_MS)
  }
  const changed = () => {
    for (const stack of stacks.values()) siteIcons.settle(stack)
    // A page closed in the tree doesn't stay loaded.
    for (const [id, tabId] of tabOfStack) {
      const nodes = stacks.get(id)?.nodes
      if (nodes) tabs.keepOnly(tabId, (name) => nodes[name] !== undefined)
    }
    // After a restart the last used tab with pages is shown: a script runs only when asked for.
    const shown = current()
    const kept = shown?.script ? byRecentUse().find((stack) => !stack.script)?.id : currentId
    store.set({
      version: STACKS_FILE_VERSION,
      current: kept ?? null,
      stacks: [...stacks.values()].filter((stack) => !stack.script || stack.script.saved),
      home,
      ...(breadcrumbs && { breadcrumbs }),
      ...storedFolders(),
    })
    record(() => archive.sync(stacks.values(), Date.now()))
    publish()
  }

  const bind = (stack: Stack, tabId: number) => {
    tabOfStack.set(stack.id, tabId)
    stackOfTab.set(tabId, stack.id)
  }

  const makeCurrent = (stack: Stack) => {
    currentId = stack.id
    stack.lastUsedAt = Date.now()
  }

  /** Shows the web page again; the browser's own pages stay open in their stack. */
  const leaveSystem = () => {
    if (!system.shown) return
    system.shown = false
    const stack = current()
    if (stack) stack.lastUsedAt = Date.now()
    publish()
  }
  const showSystemPage = (page: SystemPageId | null) => {
    system.show(page, Date.now())
    // The page is drawn by the chrome UI; the hidden web page must not keep the keyboard.
    window.webContents.focus()
    publish()
  }
  /** The same when another window's prompt or assistant may have asked for it. */
  const raiseSystemPage = (page: SystemPageId | null) => {
    if (focusedWindow()) raise(window)
    showOverview(browserWindow, false)
    showSystemPage(page)
  }
  const closeSystemPage = (page: SystemPageId) => {
    const emptied = system.close(page)
    if (emptied) {
      const stack = current()
      const tabId = stack && tabOfStack.get(stack.id)
      if (stack) stack.lastUsedAt = Date.now()
      if (typeof tabId === 'number') tabs.focus(tabId)
    }
    publish()
  }
  systemPageFocus = () => {
    if (!system.shown) return false
    showSystemPage(system.active)
    return true
  }
  // What the assistant or a skill does to the page must be seen (and captured at its real size).
  onRunStart((shown) => {
    if (shown === window) leaveSystem()
  })

  /** Takes a stack out of its own window, which is closing; its tab stays as it is. */
  const leaveWindow = (stack: Stack) => {
    const own = windows.get(stack.id)
    if (!own) return null
    windows.delete(stack.id)
    own.stack = null
    own.overview = false
    own.area.release()
    publish()
    return own.window
  }
  const closeWindow = (stack: Stack) => leaveWindow(stack)?.close()
  const raise = (target: BrowserWindow) => {
    if (target.isMinimized()) target.restore()
    target.show()
    target.focus()
  }

  const closeStack = (stack: Stack) => {
    closeWindow(stack)
    const tabId = tabOfStack.get(stack.id)
    record(() => archive.closeStack(stack, Date.now()))
    stacks.delete(stack.id)
    targets.delete(stack.id)
    tabOfStack.delete(stack.id)
    if (tabId !== undefined) {
      stackOfTab.delete(tabId)
      tabs.close(tabId)
    }
    if (currentId === stack.id) currentId = null
  }

  const addStack = (added = newStack(randomUUID(), Date.now())): LookedStack => {
    const stack = giveLook(added, stacks.values())
    // A closed stack comes back; its folder may be gone.
    if (!folders.get(stack.folderId)) delete stack.folderId
    // New stacks go on top of the order.
    place(stack, 0)
    // Keep at most MAX_STACKS: the least recently used other stacks go.
    const others = byRecentUse().filter((s) => s !== stack && s.id !== currentId && !inOwnWindow(s))
    while (stacks.size > MAX_STACKS && others.length > 0) closeStack(others.pop()!)
    return stack
  }

  const takenNames = (except: Stack) =>
    new Set([
      SYSTEM_STACK,
      ...[...stacks.values()].flatMap((s) => (s !== except && s.name !== null ? [s.name] : [])),
    ])

  /**
   * A new name the user asked for (the overview or the assistant): slugged like derived names, made
   * unique with -2, -3…; nothing changes when it has no letters or digits.
   */
  const rename = (stack: Stack, wanted: string) => {
    const asked = slug(wanted)
    if (asked) {
      if (asked !== stack.name) stack.name = uniqueName(asked, takenNames(stack))
      // The user's now: no page takes it over.
      delete stack.searchName
      changed()
    }
    return { name: stack.name ?? '', asked }
  }

  /** The stack of a tab; a tab main didn't create here (the first typed URL) gets one. */
  const stackFor = (tabId: number): Stack => {
    const known = stackOfTab.get(tabId)
    if (known !== undefined) return stacks.get(known)!
    const cur = current()
    const stack =
      cur && !tabOfStack.has(cur.id) && cur.rootId === null && !cur.script ? cur : addStack()
    bind(stack, tabId)
    if (tabs.active() === tabId) makeCurrent(stack)
    return stack
  }

  /**
   * Shows a node in its stack's tab: as it was left when its page is still loaded (ADR 0054), else
   * it loads. The tab is created, and shown if current, when it isn't live.
   */
  const goToNode = (stack: Stack, nodeId: number) => {
    const node = stack.nodes[nodeId]
    if (!node) return
    targets.set(stack.id, nodeId)
    const tabId = tabOfStack.get(stack.id)
    if (tabId === undefined) {
      const created = tabs.create({
        url: node.url,
        activate: stack.id === currentId,
        transition: 'back_forward',
      })
      bind(stack, created)
      return
    }
    if (tabs.showKept(tabId, nodeId)) {
      targets.delete(stack.id)
      return
    }
    // The nearest entry of Chromium's history with that URL, else a load.
    const history = tabs.entries(tabId)
    let best = -1
    if (history) {
      history.urls.forEach((url, index) => {
        if (index === history.index || url !== node.url) return
        if (best < 0 || Math.abs(index - history.index) < Math.abs(best - history.index)) {
          best = index
        }
      })
    }
    if (best >= 0) tabs.goToIndex(tabId, best)
    else tabs.load(tabId, node.url, 'back_forward')
    // Again: a load that this one replaced has been told of as failed.
    targets.set(stack.id, nodeId)
  }

  const switchTo = (stack: Stack) => {
    const own = windows.get(stack.id)
    if (own) {
      raise(own.window)
      tabs.focus(tabOfStack.get(stack.id)!)
      return
    }
    if (isAsleep(stack)) return wake(stack)
    leaveSystem()
    makeCurrent(stack)
    const tabId = tabOfStack.get(stack.id)
    if (tabId !== undefined) tabs.activate(tabId)
    else if (stack.activeId !== null) goToNode(stack, stack.activeId)
    else bind(stack, tabs.create({ activate: true }))
    // Focus follows to the shown page: the hidden one may have held it, and a detached view keeps
    // focus, so no webContents would see keys (Ctrl+Tab included) until a click.
    tabs.focus(tabOfStack.get(stack.id)!)
    changed()
  }

  setHistoryResolver({
    back: (tabId) => {
      const stack = stacks.get(stackOfTab.get(tabId) ?? '')
      if (!stack) return false
      const target = backTarget(stack)
      if (target !== null) goToNode(stack, target)
      return true
    },
    forward: (tabId) => {
      const stack = stacks.get(stackOfTab.get(tabId) ?? '')
      if (!stack) return false
      const target = forwardTarget(stack)
      if (target !== null) goToNode(stack, target)
      return true
    },
    canGoBack: (tabId) => {
      const stack = stacks.get(stackOfTab.get(tabId) ?? '')
      return stack !== undefined && backTarget(stack) !== null
    },
    canGoForward: (tabId) => {
      const stack = stacks.get(stackOfTab.get(tabId) ?? '')
      return stack !== undefined && forwardTarget(stack) !== null
    },
  })

  const onEvent = (event: PageEvent) => {
    switch (event.type) {
      case 'opened': {
        const stack = addStack()
        bind(stack, event.tabId)
        // Navigation shows it in the window whose page asked for it.
        const own = windows.get(stackOfTab.get(event.openerId) ?? '')
        if (event.active && own) takePlace(own, stack)
        else if (event.active) makeCurrent(stack)
        changed()
        return
      }
      // A pop-up that is done (a sign-in) gives way to the page that opened it.
      case 'closed': {
        const stack = stacks.get(stackOfTab.get(event.tabId) ?? '')
        const opener =
          event.openerId === null ? undefined : stacks.get(stackOfTab.get(event.openerId) ?? '')
        if (stack) closeAndSwitch(stack, opener)
        return
      }
      // The user or the assistant asked something of the shown tab: a typed address, back, reload.
      case 'requested':
        return leaveSystem()
      case 'activated': {
        leaveSystem()
        // An address asked for over a script's result (navigation opens it beside that).
        if (!stackOfTab.has(event.tabId) && current()?.script) {
          bind(addStack(), event.tabId)
        }
        const id = stackOfTab.get(event.tabId)
        if (id !== undefined && id !== currentId) {
          makeCurrent(stacks.get(id)!)
          changed()
        }
        return
      }
      case 'navigated':
      case 'navigated-in-page': {
        const stack = stackFor(event.tabId)
        navigated(
          stack,
          {
            url: event.url,
            entry: event.entry,
            target: targets.get(stack.id) ?? null,
            branch: event.type === 'navigated' && event.transition === 'typed',
            inPage: event.type === 'navigated-in-page',
          },
          Date.now(),
        )
        targets.delete(stack.id)
        tabs.name(event.tabId, stack.activeId!)
        if (stack.id === currentId || inOwnWindow(stack)) stack.lastUsedAt = Date.now()
        prune(stack)
        deriveName(stack, takenNames(stack), false)
        changed()
        return
      }
      case 'failed': {
        const id = stackOfTab.get(event.tabId)
        if (id !== undefined) targets.delete(id)
        return
      }
      case 'title': {
        const id = stackOfTab.get(event.tabId)
        const stack = id === undefined ? undefined : stacks.get(id)
        if (!stack) return
        setTitle(stack, event.title)
        deriveName(stack, takenNames(stack), false)
        changed()
        return
      }
      case 'icon': {
        const stack = stacks.get(stackOfTab.get(event.tabId) ?? '')
        if (!stack) return
        siteIcons.found(stack, event.image)
        changed()
        return
      }
      case 'loaded': {
        const id = stackOfTab.get(event.tabId)
        const stack = id === undefined ? undefined : stacks.get(id)
        if (stack && deriveName(stack, takenNames(stack), true)) changed()
        return
      }
      // Sound isn't stored: only the stacks' indicators change.
      case 'audio': {
        if (stackOfTab.has(event.tabId)) publish()
        return
      }
    }
  }
  onPageEvent(onEvent)

  onPageDeleted((key) => {
    // Undo must not bring back a page that was deleted.
    undo = null
    siteIcons.clear()
    record(() => archive.forgetPage(key))
    publish()
  })
  onPageMoved((from, to) => record(() => archive.rekey(from, to)))
  onHistoryCleared((all) => {
    undo = null
    siteIcons.clear()
    record(() => archive.clear())
    if (!all) return publish()
    // Results of scripts are made from the history.
    const made = [...stacks.values()].filter((stack) => stack.script)
    made.forEach((stack) => closeAndSwitch(stack))
    for (const stack of [...stacks.values()]) {
      if (stack.id === currentId || inOwnWindow(stack)) trimToActive(stack)
      else closeStack(stack)
    }
    // Their names tell what was read, too.
    const kept = [...stacks.values()].map((stack) => stack.folderId)
    folders.keepOnly((id) => kept.some((folderId) => isInside(folders.list(), folderId, id)))
    changed()
  })

  stackImporter = (groups) => {
    const known = new Set(
      [...stacks.values()]
        .filter((stack) => stack.imported !== undefined)
        .flatMap((stack) => Object.values(stack.nodes).map((node) => addressOf(node.url))),
    )
    const importedAt = Date.now()
    let created = 0
    let skipped = 0
    // Newest first, so the groups that matter most are the ones that fit.
    for (const group of [...groups].sort((a, b) => b.lastAt - a.lastAt)) {
      if (group.pages.length < 2 || mostlyKnown(group, known) || stacks.size >= MAX_STACKS) {
        skipped++
        continue
      }
      const stack = stackFromImport(randomUUID(), group, takenNames(newStack('', 0)), importedAt)
      // Imported stacks go to the bottom of the order, behind the user's own.
      stacks.set(stack.id, giveLook(stack, stacks.values()))
      group.pages.forEach((page) => known.add(addressOf(page.url)))
      created++
    }
    if (created > 0) changed()
    return { created, skipped }
  }

  const parseStackId = (channel: string, value: unknown): LookedStack => {
    const stack = typeof value === 'string' ? stacks.get(value) : undefined
    if (!stack) throw new TypeError(`${channel} expects the id of an open tab`)
    return stack
  }

  ipc.handle(channels.state, () => state())
  ipc.handle(channels.system, () => system.state())
  const parseSystemPage = (channel: string, value: unknown): SystemPageId => {
    if (!isSystemPage(value)) throw new TypeError(`${channel} expects one of the browser's pages`)
    return value
  }
  ipc.handle(channels.openSystemPage, (value) => {
    const page = parseSystemPage(channels.openSystemPage, value)
    // Asked for from the menu, say: it must be seen.
    showOverview(browserWindow, false)
    raiseSystemPage(page)
  })
  ipc.handle(channels.closeSystemPage, (value) =>
    closeSystemPage(parseSystemPage(channels.closeSystemPage, value)),
  )
  /** An open page of the System stack by its node id. */
  const parseSystemNode = (channel: string, value: unknown): SystemPageId => {
    const page = systemPageAt(value)
    if (!page || !system.has(page)) {
      throw new TypeError(`${channel} expects an open page of the ${SYSTEM_STACK} tab`)
    }
    return page
  }
  const goToNodeOf = (stack: Stack | null, value: unknown) => {
    if (stack?.script && value === SCRIPT_NODE) return switchTo(stack)
    if (!stack || typeof value !== 'number' || !stack.nodes[value]) {
      throw new TypeError(`${channels.goToNode} expects a node of the current tab`)
    }
    goToNode(stack, value)
  }
  ipc.handle(channels.goToNode, (value) => {
    if (system.shown) return showSystemPage(parseSystemNode(channels.goToNode, value))
    goToNodeOf(current(), value)
  })
  ipc.handle(channels.switch, (value) => {
    if (value === SYSTEM_STACK && system.size > 0) return showSystemPage(system.active)
    switchTo(parseStackId(channels.switch, value))
  })
  // Every window has the overview, which changes any stack.
  everyWindow.handle(channels.rename, (value) => {
    const { stackId, name } = (typeof value === 'object' && value !== null ? value : {}) as {
      stackId?: unknown
      name?: unknown
    }
    if (typeof name !== 'string' || name.length > 200) {
      throw new TypeError(`${channels.rename} expects { stackId, name: string }`)
    }
    return rename(parseStackId(channels.rename, stackId), name).name
  })
  everyWindow.handle(channels.setLook, (value) => {
    const { stackId, color, icon } = (typeof value === 'object' && value !== null ? value : {}) as {
      stackId?: unknown
      color?: unknown
      icon?: unknown
    }
    if (!isStackColor(color) || (icon !== null && !isStackIcon(icon))) {
      throw new TypeError(`${channels.setLook} expects { stackId, color, icon } of the known ones`)
    }
    const stack = parseStackId(channels.setLook, stackId)
    stack.color = color
    if (icon === null) delete stack.ownIcon
    else stack.ownIcon = icon
    changed()
  })
  // Drag-and-drop and Alt+↑/↓ in the overview; the same order move_tab changes.
  everyWindow.handle(channels.move, (value) => {
    const { stackId, index } = (typeof value === 'object' && value !== null ? value : {}) as {
      stackId?: unknown
      index?: unknown
    }
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) {
      throw new TypeError(`${channels.move} expects { stackId, index: integer ≥ 0 }`)
    }
    place(parseStackId(channels.move, stackId), index)
    changed()
  })

  // A spare tab waits at the home page in the background, so a new stack shows it at once.
  // Navigation holds its events until it's shown: history and the tree don't see it before.
  let spare: { tabId: number; url: string; createdAt: number } | null = null
  let spareTimer: ReturnType<typeof setTimeout> | null = null
  const dropSpare = () => {
    if (spareTimer !== null) clearTimeout(spareTimer)
    spareTimer = null
    if (spare) tabs.close(spare.tabId)
    spare = null
  }
  const prepareSpare = () => {
    dropSpare()
    if (home === null) return
    const tabId = tabs.prepare(home)
    if (tabId === null) return
    spare = { tabId, url: home, createdAt: Date.now() }
    spareTimer = setTimeout(prepareSpare, SPARE_MAX_AGE_MS)
  }
  const scheduleSpare = () => {
    dropSpare()
    if (home !== null) spareTimer = setTimeout(prepareSpare, SPARE_DELAY_MS)
  }
  /** The spare's tab if it can be shown (current home page, fresh, not failed), else null. */
  const takeSpare = (): number | null => {
    const taken = spare
    spare = null
    if (!taken) return null
    const usable =
      taken.url === home &&
      Date.now() - taken.createdAt <= SPARE_MAX_AGE_MS &&
      (tabs.prepared(taken.tabId) ?? 'failed') !== 'failed'
    if (usable) return taken.tabId
    tabs.close(taken.tabId)
    return null
  }

  /**
   * Starts a new stack in a new tab, or fills the empty current stack: at the home page (its root,
   * the stack named after the next page), else empty at the prompt.
   */
  const openNewStack = () => {
    leaveSystem()
    const cur = current()
    // An empty current stack already is a new one; it only needs the home page.
    const empty = cur && cur.rootId === null && !cur.script ? cur : null
    const emptyTab = empty && tabOfStack.get(empty.id)
    if (empty && home === null) return
    const spareTab = takeSpare()
    if (spareTab !== null) {
      const stack = empty ?? addStack()
      makeCurrent(stack)
      stack.startRoot = true
      // Shown before the empty stack's tab closes, so the placeholder doesn't flash.
      bind(stack, spareTab)
      tabs.activate(spareTab)
      if (emptyTab !== undefined && emptyTab !== null) {
        stackOfTab.delete(emptyTab)
        tabs.close(emptyTab)
      }
      tabs.focus(spareTab)
      scheduleSpare()
      changed()
      return
    }
    if (emptyTab !== undefined && emptyTab !== null && home !== null) {
      empty!.startRoot = true
      tabs.load(emptyTab, home, 'typed')
      tabs.focus(emptyTab)
      scheduleSpare()
      return
    }
    const stack = empty ?? addStack()
    makeCurrent(stack)
    // Without a home page the new stack starts at the prompt.
    if (home === null) {
      window.webContents.focus()
      ipc.send(promptChannels.open, null)
    } else stack.startRoot = true
    const tabId = tabs.create({
      activate: true,
      ...(home !== null && { url: home, transition: 'typed' as const }),
    })
    bind(stack, tabId)
    if (home !== null) {
      tabs.focus(tabId)
      scheduleSpare()
    }
    changed()
  }
  ipc.handle(channels.create, (folderId) => {
    const folder = folderId === undefined ? null : parseFolder(channels.create, folderId)
    openNewStack()
    const stack = current()
    if (!folder || !stack) return
    stack.folderId = folder.id
    changed()
  })

  const parseAddress = (value: unknown): string => {
    const url = parseHome(value)
    if (url === null) throw new TypeError(`${channels.openAddress} expects an http(s) URL`)
    return url
  }
  /** Still new: without a page, or with only the home page it opened at. */
  const isUnused = (stack: Stack) =>
    !stack.script && (stack.rootId === null || (stack.startRoot === true && nodeCount(stack) === 1))
  /** Loads a typed address in the stack a window shows while that is still new; returns whether it did. */
  const openInUnused = (stack: Stack | null, url: string): boolean => {
    const tabId = stack && tabOfStack.get(stack.id)
    if (!stack || typeof tabId !== 'number' || !isUnused(stack)) return false
    // The home page hasn't arrived yet: the address is the root in its place.
    if (stack.rootId === null) delete stack.startRoot
    tabs.load(tabId, url, 'typed')
    tabs.focus(tabId)
    return true
  }
  ipc.handle(channels.openAddress, (value) => {
    const url = parseAddress(value)
    leaveSystem()
    if (openInUnused(current(), url)) return
    const stack = addStack()
    makeCurrent(stack)
    const tabId = tabs.create({ activate: true, url, transition: 'typed' })
    bind(stack, tabId)
    tabs.focus(tabId)
    changed()
  })
  // The assistant's new_tab tool (and macros replaying it) open stacks like Ctrl/Cmd+T;
  // list_tabs and the stack count in its browser state read them; switch_tab, close_tab and
  // close_page act like the overview's cards and × and the tree's ×.
  const stackNamed = (name: string): Stack => {
    const stack = name ? byName(name) : undefined
    if (!stack) throw new TypeError(`No tab is named @${name}. Call list_tabs to see them.`)
    return stack
  }
  const folderNamed = (path: string): StackFolder => {
    const folder = folderAt(folders.list(), splitPath(path))
    if (!folder) throw new TypeError(`There is no folder ${path}. Call list_tabs to see them.`)
    // The one kept, not the copy that was listed.
    return folders.get(folder.id)!
  }
  provideStacks((from) => ({
    open: () => {
      const own = windowIn(from)
      if (own) openNewStackIn(own)
      else openNewStack()
    },
    openWindow: () => openNewWindow(),
    list: (): StackInfo[] =>
      inOrder().map((stack) => {
        const audio = audioOf(stack)
        return {
          ...(audio && { audio }),
          name: stack.name ?? '',
          rootTitle: rootTitle(stack),
          current: stack === (windowIn(from)?.stack ?? current()),
          imported: stack.imported !== undefined,
          ...(stack.folderId !== undefined && { folder: pathName(folders.list(), stack.folderId) }),
          ...(stack.script && { script: true as const }),
          // The result of a script isn't a page the assistant can act on.
          pages: pageRefs(pageRows(stack)).map((row) => ({
            title: row.title,
            url: row.url,
            depth: row.depth,
            ref: row.ref,
            active: row.id === stack.activeId,
          })),
        }
      }),
    rename: (name, wanted) => {
      const stack = byName(name)
      return stack ? rename(stack, wanted) : null
    },
    move: (name, position) => {
      const stack = byName(name)
      if (!stack) return false
      place(stack, Math.max(0, position - 1))
      changed()
      return true
    },
    mute: (name, muted) => {
      if (name === null) return mutePages(stacks.values(), muted)
      const stack = byName(name)
      return stack ? mutePages([stack], muted) : null
    },
    switch: (name) => {
      const stack = byName(name)
      if (!stack) return false
      // The assistant acts on the page its window shows, so the stack comes there.
      const own = windowIn(from)
      if (own) showIn(own, stack)
      else {
        closeWindow(stack)
        switchTo(stack)
      }
      return true
    },
    close: (name) => {
      const stack = byName(name)
      if (stack) closeAndSwitch(stack)
      return stack !== undefined
    },
    // Like the page's × in the tree or, with its children, Ctrl/Cmd+Alt+W, in any stack.
    closePage: (name, ref, children) => {
      const stack = byName(name)
      const row = stack && pageRefs(rows(stack)).find((candidate) => candidate.ref === ref)
      if (!stack || !row) return false
      closePages(stack, row.id, children)
      return true
    },
    folders: {
      list: () =>
        folders.list().map(({ id }) => ({
          path: pathName(folders.list(), id),
          stacks: inOrder().filter((stack) => stack.folderId === id).length,
          folders: folders.list().filter((folder) => folder.parentId === id).length,
        })),
      group: (names, path) => {
        const grouped = names.map(stackNamed)
        const to = splitPath(path)
        const folder = to.length === 0 ? null : folders.ensure(to)
        grouped.forEach((stack) => putInto(stack, folder?.id ?? null))
        changed()
        return pathName(folders.list(), folder?.id)
      },
      move: (path, wanted) => {
        const folder = folderNamed(path)
        const to = splitPath(wanted)
        const name = to.pop()
        if (name === undefined) throw new TypeError('A folder needs a name.')
        // Checked before a missing folder on the way is made.
        const above = splitPath(path).map((part) => part.toLowerCase())
        if (above.length <= to.length && above.every((part, n) => part === to[n]!.toLowerCase())) {
          throw new TypeError('A folder can’t be put into itself or a folder inside it.')
        }
        folders.move(folder, to.length === 0 ? null : folders.ensure(to).id)
        folders.rename(folder, name)
        changed()
        return pathName(folders.list(), folder.id)
      },
      remove: (path) => removeFolder(folderNamed(path)),
      open: (path) => openFolder(folderNamed(path)),
    },
  }))
  /**
   * Shows the next stack in the browser window after `leave` took the current one out of it: the
   * most recently used one, unless `wanted` says which.
   */
  const moveOn = (leave: () => void, wanted?: Stack) => {
    // Closing a stack from the list leaves the browser's own page that is shown in place.
    const staysShown = system.shown
    const next = wanted && !inOwnWindow(wanted) ? wanted : nextStack()
    leave()
    if (next) switchTo(next)
    // The last stack left: a new one at the home page.
    else if (home !== null) openNewStack()
    else tabs.activate(null)
    if (staysShown && !system.shown) showSystemPage(system.active)
    // It is in a window of its own: that one comes to the front.
    if (wanted && inOwnWindow(wanted)) switchTo(wanted)
  }
  /**
   * Closes a stack. The window that showed it goes on to `next`, or to one used before; a stack's
   * own window that showed no other one, or none that is still free, closes.
   */
  const closeAndSwitch = (stack: Stack, next?: Stack) => {
    const own = shownIn(stack)
    if (stack.id === currentId) moveOn(() => closeStack(stack), next)
    else {
      const back = own && [next, ...own.before.map((id) => stacks.get(id)).reverse()]
      const free = back?.find((other) => other && other !== stack && !isShown(other))
      if (own && free) showIn(own, stacks.get(free.id)!)
      closeStack(stack)
      if (own && next && isShown(next) && shownIn(next) !== own) goToWindow(next)
    }
    changed()
  }

  /**
   * Closes a page of any stack, alone or with its branch; with its last page the stack goes. When
   * the page it shows closed, a stack without a live tab loads the next one once switched to.
   */
  const closePages = (stack: Stack, nodeId: number, branch: boolean) => {
    if (nodeId === stack.rootId && (branch || nodeCount(stack) === 1)) {
      closeAndSwitch(stack)
      return
    }
    const wasActive = (branch ? removeBranch : removeNode)(stack, nodeId)
    if (wasActive && tabOfStack.has(stack.id)) goToNode(stack, stack.activeId!)
    changed()
  }

  /** The stack's tab, made and loading its page if it has none yet. */
  const tabFor = (stack: Stack): number => {
    if (!tabOfStack.has(stack.id)) {
      if (stack.activeId !== null) goToNode(stack, stack.activeId)
      else bind(stack, tabs.create({ activate: false }))
    }
    return tabOfStack.get(stack.id)!
  }
  /** Notes that a window of its own now shows this stack, not the one before. */
  const takePlace = (own: OwnWindow, stack: LookedStack) => {
    if (own.stack) {
      windows.delete(own.stack.id)
      own.before = [...own.before.filter((id) => id !== own.stack!.id), own.stack.id]
    }
    own.stack = stack
    windows.set(stack.id, own)
    stack.lastUsedAt = Date.now()
  }
  /** Shows a stack in a stack's own window, wherever it was; the one shown there goes back to the others. */
  const showIn = (own: OwnWindow, stack: LookedStack) => {
    if (own.stack === stack) return
    // A script's result has only the browser window.
    if (stack.script) return goToWindow(stack)
    closeWindow(stack)
    const leave = () => {
      takePlace(own, stack)
      if (stack.id === currentId) currentId = null
    }
    if (stack.id === currentId) moveOn(leave)
    else leave()
    const tabId = tabFor(stack)
    own.area.show(tabId)
    tabs.focus(tabId)
    changed()
  }
  /** A new stack for a window of its own, its tab not shown yet. */
  const newStackAside = () => {
    const stack = addStack()
    if (home !== null) stack.startRoot = true
    const tab = {
      activate: false,
      ...(home !== null && { url: home, transition: 'typed' as const }),
    }
    bind(stack, takeSpare() ?? tabs.create(tab))
    if (home !== null) scheduleSpare()
    return stack
  }
  /** Without a home page a new stack starts at the prompt. */
  const startAtPrompt = (own: OwnWindow) => {
    own.window.webContents.focus()
    own.ipc.send(promptChannels.open, null)
  }
  /** `openNewStack` for a stack's own window. */
  const openNewStackIn = (own: OwnWindow) => {
    // An empty one already is a new one.
    if (home !== null || own.stack?.rootId !== null) showIn(own, newStackAside())
    if (home === null) startAtPrompt(own)
  }

  /** Moves a stack to a window of its own: its pages, its page and an assistant (ADR 0036). */
  const showInWindow = (stack: LookedStack) => {
    if (inOwnWindow(stack)) return switchTo(stack)
    const opened = openWindow()
    const own: OwnWindow = {
      ...opened,
      area: tabs.addWindow(opened.window, opened.ipc),
      stack: null,
      before: [],
      overview: false,
    }
    showIn(own, stack)

    own.ipc.handle(channels.state, () => windowState(own, own.stack!))
    serveOverview(own)
    own.ipc.handle(channels.close, (value) => closeFrom(own, value))
    own.ipc.handle(channels.create, (folderId) => {
      const folder = folderId === undefined ? null : parseFolder(channels.create, folderId)
      openNewStackIn(own)
      if (folder) putInto(own.stack!, folder.id)
      changed()
    })
    own.ipc.handle(channels.openAddress, (value) => {
      const url = parseAddress(value)
      if (openInUnused(own.stack, url)) return
      const added = addStack()
      bind(added, tabs.create({ activate: false, url, transition: 'typed' }))
      showIn(own, added)
    })
    own.ipc.handle(channels.goToNode, (value) => goToNodeOf(own.stack, value))
    own.ipc.handle(channels.closeNode, (value) => closeNodeOf(own.stack, value))
    own.ipc.handle(channels.closeBranch, (value) => closeBranchOf(own.stack, value))
    // `@name` in the window's prompt: a stack shown in another window stays there.
    own.ipc.handle(channels.switch, (value) => {
      if (value === SYSTEM_STACK && system.size > 0) return raiseSystemPage(system.active)
      const wanted = parseStackId(channels.switch, value)
      if (isShown(wanted)) goToWindow(wanted)
      else showIn(own, wanted)
    })
    own.ipc.handle(channels.openPage, (value) => {
      const target = parsePage(channels.openPage, value)
      if ('system' in target) return raiseSystemPage(target.system)
      if (isShown(target.stack)) goToWindow(target.stack)
      else {
        // Without a tab yet, only the page asked for is loaded.
        if (!tabOfStack.has(target.stack.id)) target.stack.activeId = target.nodeId
        showIn(own, target.stack)
      }
      openPage(target.stack, target.nodeId)
    })
    own.ipc.handle(channels.toMainWindow, () => {
      const shown = own.stack!
      closeWindow(shown)
      switchTo(shown)
      raise(window)
    })
    catchKeys(own.window.webContents)
    for (const popup of popups) {
      providePageOverlay(own.window, own.ipc, popup, (contents) => catchKeys(contents, () => own))
    }
    // Closed by the user: the stack goes back to the others, its page as it is, unless there is
    // nothing in it. Before the window is gone, or it would take the page view with it.
    own.window.on('close', () => {
      const shown = own.stack
      if (!shown) return
      leaveWindow(shown)
      if (!isUnused(shown) || shown.name !== null) return
      closeStack(shown)
      changed()
    })
    own.window.once('show', () => {
      // Without a home page a new stack starts at the prompt.
      if (home === null && own.stack?.rootId === null) return startAtPrompt(own)
      const tabId = own.stack && tabOfStack.get(own.stack.id)
      if (typeof tabId === 'number') tabs.focus(tabId)
    })
    own.load()
  }
  /** Ctrl/Cmd+N: a new stack at the home page in a window of its own. */
  const openNewWindow = () => showInWindow(newStackAside())
  /** Brings the window that shows the stack to the front. */
  const goToWindow = (stack: Stack) => {
    showOverview(shownIn(stack) ?? browserWindow, false)
    if (!inOwnWindow(stack)) raise(window)
    switchTo(stack)
  }

  const parseFolder = (channel: string, value: unknown): StackFolder => {
    const folder = folders.get(value)
    if (!folder) throw new TypeError(`${channel} expects the id of a folder`)
    return folder
  }
  /** A folder's id, or null for the top level. */
  const parsePlace = (channel: string, value: unknown) =>
    value === null ? null : parseFolder(channel, value).id
  const parseFolderName = (channel: string, value: unknown): string => {
    if (typeof value !== 'string' || value.length > 200) {
      throw new TypeError(`${channel} expects a name of at most 200 characters`)
    }
    return value
  }
  const fieldsOf = (value: unknown) =>
    (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const putInto = (stack: Stack, folderId: string | null) => {
    if (folderId === null) delete stack.folderId
    else stack.folderId = folderId
  }
  const removeFolder = (folder: StackFolder) => {
    folders.remove(folder)
    for (const stack of stacks.values()) {
      if (stack.folderId === folder.id) putInto(stack, folder.parentId)
    }
    changed()
  }
  everyWindow.handle(channels.createFolder, (value) => {
    const { name, parentId } = fieldsOf(value)
    const { id } = folders.create(
      parseFolderName(channels.createFolder, name),
      parsePlace(channels.createFolder, parentId),
    )
    changed()
    return id
  })
  everyWindow.handle(channels.renameFolder, (value) => {
    const { folderId, name } = fieldsOf(value)
    folders.rename(
      parseFolder(channels.renameFolder, folderId),
      parseFolderName(channels.renameFolder, name),
    )
    changed()
  })
  everyWindow.handle(channels.removeFolder, (value) =>
    removeFolder(parseFolder(channels.removeFolder, value)),
  )
  everyWindow.handle(channels.moveToFolder, (value) => {
    const { stackIds, folderIds, folderId } = fieldsOf(value)
    if (!Array.isArray(stackIds) || !Array.isArray(folderIds)) {
      throw new TypeError(`${channels.moveToFolder} expects { stackIds, folderIds, folderId }`)
    }
    const place = parsePlace(channels.moveToFolder, folderId)
    const movedStacks = stackIds.map((id) => parseStackId(channels.moveToFolder, id))
    const movedFolders = folderIds.map((id) => parseFolder(channels.moveToFolder, id))
    // All or nothing.
    if (movedFolders.some((folder) => !folders.canMove(folder, place))) {
      throw new TypeError(`${channels.moveToFolder}: a folder can't be put into itself`)
    }
    movedFolders.forEach((folder) => folders.move(folder, place))
    movedStacks.forEach((stack) => putInto(stack, place))
    changed()
  })
  everyWindow.handle(channels.setFolderView, (value) => {
    if (typeof value !== 'boolean') {
      throw new TypeError(`${channels.setFolderView} expects a boolean`)
    }
    folderView = value
    changed()
  })

  /** Puts a window where `box` is, whatever state it was in. */
  const placeWindow = (target: BrowserWindow, box: Box) => {
    if (target.isFullScreen()) target.setFullScreen(false)
    if (target.isMinimized() || target.isMaximized()) target.restore()
    // On Windows a window's bounds have an invisible border to resize it by, all but the outermost
    // pixel of its frame: without it the windows would stand apart.
    const frame =
      process.platform === 'win32' ? target.getContentBounds().x - target.getBounds().x : 0
    target.setBounds(withBorder(box, Math.max(0, frame - 1)))
  }
  /**
   * Shows a folder's stacks in windows of their own that share the browser window's screen, the
   * first one in use (ADR 0044). Returns how many of them fit.
   */
  const openFolder = (folder: StackFolder) => {
    const inside = inOrder().filter((s) => s.folderId === folder.id && s.activeId !== null)
    if (folders.hasFolders(folder.id)) {
      throw new TypeError(`The folder ${folder.name} has folders inside; open one of those.`)
    }
    if (inside.length === 0) throw new TypeError(`The folder ${folder.name} has no pages to show.`)
    const area = screen.getDisplayMatching(window.getBounds()).workArea
    const shown = inside.slice(0, windowsThatFit(area))
    const boxes = tiles(shown.length, area)
    const opening = new Set<string>()
    const useFirst = () => {
      const first = windows.get(shown[0]!.id)
      if (opening.size > 0 || !first) return
      raise(first.window)
      tabs.focus(tabOfStack.get(shown[0]!.id)!)
    }
    // The current one last: the browser window then goes on to a stack that stays there.
    const isCurrent = (stack: Stack) => Number(stack.id === currentId)
    for (const stack of [...shown].sort((a, b) => isCurrent(a) - isCurrent(b))) {
      const isNew = !inOwnWindow(stack)
      if (isNew) {
        opening.add(stack.id)
        showInWindow(stack)
      }
      const { window: target } = windows.get(stack.id)!
      placeWindow(target, boxes[shown.indexOf(stack)]!)
      if (!isNew) raise(target)
      else {
        target.once('show', () => {
          opening.delete(stack.id)
          useFirst()
        })
      }
    }
    useFirst()
    return { opened: shown.length, stacks: inside.length }
  }
  everyWindow.handle(channels.openFolder, (value) => {
    openFolder(parseFolder(channels.openFolder, value))
  })

  everyWindow.handle(channels.openWindow, (value) => {
    const stack = parseStackId(channels.openWindow, value)
    if (stack.activeId === null) throw new TypeError(`${channels.openWindow}: no page to show yet`)
    showInWindow(stack)
  })
  const closeFrom = (from: Surface, value: unknown) => {
    if (value === SYSTEM_STACK && system.size > 0) {
      for (const page of system.state().open) closeSystemPage(page)
    } else closeAndSwitch(parseStackId(channels.close, value))
    // The next stack's page took the keyboard; while the overview covers it, it goes back there.
    if (from.overview) from.window.webContents.focus()
  }
  ipc.handle(channels.close, (value) => closeFrom(browserWindow, value))
  /** Closes the tab of a script's result when its only row is closed; whether it was one. */
  const closedScript = (value: unknown) => {
    const stack = current()
    if (!stack?.script || value !== SCRIPT_NODE) return false
    closeAndSwitch(stack)
    return true
  }
  const nodeIn = (channel: string, stack: LookedStack | null, value: unknown) => {
    if (!stack || typeof value !== 'number' || !stack.nodes[value]) {
      throw new TypeError(`${channel} expects a node of the current tab`)
    }
    return { stack, nodeId: value }
  }
  const closeNodeOf = (shown: LookedStack | null, value: unknown) => {
    const { stack, nodeId } = nodeIn(channels.closeNode, shown, value)
    undo = null
    closePages(stack, nodeId, false)
  }
  const closeBranchOf = (shown: LookedStack | null, value: unknown) => {
    const { stack, nodeId } = nodeIn(channels.closeBranch, shown, value)
    const branch = branchOf(stack, nodeId)
    const { title, url } = branch[0]!
    const whole = nodeId === stack.rootId
    const last = whole && stack.id === currentId && !nextStack()
    const from = shownIn(stack)
    undo =
      branch.length < 2
        ? null
        : {
            id: ++closes,
            title: title || url,
            children: branch.length - 1,
            stack,
            branch: whole ? null : branch,
            activeId: stack.activeId,
            index: inOrder().indexOf(stack),
            opened: null,
            from,
          }
    closePages(stack, nodeId, true)
    if (undo && last) undo.opened = currentId
  }
  ipc.handle(channels.closeNode, (value) => {
    if (system.shown) return closeSystemPage(parseSystemNode(channels.closeNode, value))
    if (closedScript(value)) return
    closeNodeOf(current(), value)
  })
  ipc.handle(channels.closeBranch, (value) => {
    if (system.shown) return closeSystemPage(parseSystemNode(channels.closeBranch, value))
    if (closedScript(value)) return
    closeBranchOf(current(), value)
  })
  const undoClose = (value: unknown) => {
    const closed = undoable()
    if (!closed || value !== closed.id) {
      throw new TypeError(`${channels.undoClose} expects the id of the last close`)
    }
    undo = null
    const { stack, branch, activeId, from } = closed
    if (branch) {
      restoreBranch(stack, branch)
      // Back to the page shown before, unless the user has moved on from the one shown instead.
      const back =
        branch.some(({ id }) => id === activeId) && stack.activeId === branch[0]!.parentId
      openPage(stack, back ? activeId! : stack.activeId!)
      prune(stack)
      changed()
      return
    }
    if (stack.name !== null) stack.name = uniqueName(stack.name, takenNames(stack))
    addStack(stack)
    place(stack, closed.index)
    if (from?.stack) showIn(from, stack)
    else switchTo(stack)
    // The new stack that only stood in for the closed one goes, unless it was used.
    const opened = closed.opened === null ? undefined : stacks.get(closed.opened)
    if (opened?.startRoot && nodeCount(opened) <= 1) {
      closeStack(opened)
      changed()
    }
  }
  everyWindow.handle(channels.undoClose, undoClose)
  // In every window: the ribbon's list has the pages of all of them.
  everyWindow.handle(channels.setMuted, (value) => {
    const { stackId, muted } = (typeof value === 'object' && value !== null ? value : {}) as {
      stackId?: unknown
      muted?: unknown
    }
    if (typeof muted !== 'boolean') {
      throw new TypeError(`${channels.setMuted} expects { stackId, muted: boolean }`)
    }
    mutePages([parseStackId(channels.setMuted, stackId)], muted)
  })
  everyWindow.handle(channels.muteAll, (muted) => {
    if (typeof muted !== 'boolean') throw new TypeError(`${channels.muteAll} expects a boolean`)
    mutePages(stacks.values(), muted)
  })
  everyWindow.handle(channels.sound, () => pageSounds())
  everyWindow.handle(channels.home, () => home)
  everyWindow.handle(channels.setHome, (value) => {
    const url = value === null ? null : parseHome(value)
    if (value !== null && url === null) {
      throw new TypeError(`${channels.setHome} expects an http(s) URL or null`)
    }
    if (url !== home) {
      home = url
      scheduleSpare()
    }
    changed()
  })

  everyWindow.handle(channels.setBreadcrumbs, (value) => {
    if (typeof value !== 'boolean') {
      throw new TypeError(`${channels.setBreadcrumbs} expects a boolean`)
    }
    breadcrumbs = value
    changed()
  })

  // The overview of all stacks covers the window, page included. Main hides the page view while it
  // is open, and tells the UI to close it when something else asks to be seen.
  type Surface = Pick<ExtraWindow, 'window' | 'ipc'> & {
    area: Pick<WindowArea, 'page'>
    overview: boolean
  }
  const browserWindow: Surface = { window, ipc, area: { page: getPage()! }, overview: false }
  const showOverview = (on: Surface, shown: boolean) => {
    // Not open: closed already, or closed here while the UI was still opening it.
    if (!on.overview) return
    on.overview = shown
    on.area.page.setHidden(shown, 'stacks')
    if (!shown) on.ipc.send(channels.command, 'overview-close')
  }
  const serveOverview = (on: Surface) => {
    // The page shows through the overview as a picture, as its view would lie on top.
    on.ipc.handle(channels.coverForOverview, async () => {
      on.overview = true
      const contents = on === browserWindow && system.shown ? null : on.area.page.contents()
      if (!contents) return null
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        const image = await Promise.race([
          contents.capturePage(),
          // A page that doesn't paint must not keep the overview from opening.
          new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), COVER_TIMEOUT_MS)
          }),
        ])
        const width = image?.getSize().width ?? 0
        if (!image || width === 0) return null
        const scaled = width > COVER_WIDTH ? image.resize({ width: COVER_WIDTH }) : image
        return `data:image/jpeg;base64,${scaled.toJPEG(70).toString('base64')}`
      } catch (error) {
        console.warn('Could not capture the page', error)
        return null
      } finally {
        clearTimeout(timer)
      }
    })
    on.ipc.handle(channels.overviewShown, (value) => {
      if (typeof value !== 'boolean') {
        throw new TypeError(`${channels.overviewShown} expects a boolean`)
      }
      showOverview(on, value)
    })
  }
  serveOverview(browserWindow)

  /** The own window of a stack that has the focus: the menu's items act there. */
  const focusedWindow = () => [...windows.values()].find((own) => own.window.isFocused())
  /** The own window of a stack whose chrome UI or page this is. */
  const windowOf = (contents: WebContents) => {
    const tabId = tabs.idOf(contents)
    const own = tabId === null ? undefined : windows.get(stackOfTab.get(tabId) ?? '')
    return own ?? [...windows.values()].find((other) => other.window.webContents === contents)
  }
  // Ctrl/Cmd+R, +T, +W and +E go to the UI, which runs them like its buttons (and knows whether the
  // assistant runs). They're caught before the page or the menu sees them:
  // a page view doesn't always pass them on to the menu, and Chromium's own Ctrl+R mustn't run.
  // Ctrl/Cmd+B (show or hide the stacks panel) goes the same way but leaves focus where it is.
  // They act in the window they are pressed in.
  /** Commands that leave the keyboard where it is: in the page, say, to press Alt+← again. */
  const keepsFocus = (name: StackCommand) =>
    name === 'toggle-panel' || name === 'page-back' || name === 'page-forward'
  const command = (name: StackCommand, own = focusedWindow()) => {
    // No window's page changes, so an assistant that runs there isn't disturbed.
    if (name === 'new-window') return openNewWindow()
    // Over the page the search takes the keyboard itself; asked for again it keeps it. By way of the
    // chrome UI a breadcrumb would have it for a moment, whose key hints move the page.
    if (name === 'search' && breadcrumbs) {
      return (own?.ipc ?? ipc).send(channels.command, name)
    }
    const on: Surface = own ?? browserWindow
    if (!name.startsWith('overview')) {
      // A page that can't be seen is neither closed, reloaded nor left.
      if (
        on.overview &&
        ['close-page', 'close-branch', 'reload', 'page-back', 'page-forward'].includes(name)
      )
        return
      showOverview(on, false)
    }
    // Right after a switch the new order must be there first: Ctrl+Tab steps through it.
    else if (timer !== null) publishNow()
    if (!keepsFocus(name)) on.window.webContents.focus()
    on.ipc.send(channels.command, name)
  }
  fileMenu.push(
    {
      id: 'stacks-reload',
      label: 'Reload Page',
      accelerator: 'CmdOrCtrl+R',
      click: () => command('reload'),
    },
    {
      id: 'stacks-new',
      label: 'New Tab',
      accelerator: 'CmdOrCtrl+T',
      click: () => command('new'),
    },
    {
      id: 'stacks-new-window',
      label: 'New Window',
      accelerator: 'CmdOrCtrl+N',
      click: () => command('new-window'),
    },
    {
      id: 'stacks-close-page',
      label: 'Close Page',
      accelerator: 'CmdOrCtrl+W',
      click: () => command('close-page'),
    },
    {
      id: 'stacks-close-branch',
      label: 'Close Page with Child Pages',
      accelerator: 'CmdOrCtrl+Alt+W',
      click: () => command('close-branch'),
    },
    {
      id: 'stacks-focus-tree',
      label: 'Focus Page List',
      accelerator: 'CmdOrCtrl+E',
      click: () => command('focus-tree'),
    },
    {
      id: 'stacks-search',
      label: 'Search Page History',
      accelerator: 'CmdOrCtrl+Shift+F',
      click: () => command('search'),
    },
    {
      id: 'stacks-toggle',
      label: 'Toggle Page List',
      accelerator: 'CmdOrCtrl+B',
      click: () => command('toggle-panel'),
    },
    {
      id: 'stacks-window',
      label: 'Open Tab in New Window',
      click: () => command('open-window'),
    },
    // The keys below are only shown here; before-input-event handles them.
    {
      id: 'stacks-page-back',
      label: 'Previous Page',
      accelerator: pageStepKeys(process.platform).back,
      registerAccelerator: false,
      click: () => command('page-back'),
    },
    {
      id: 'stacks-page-forward',
      label: 'Next Page',
      accelerator: pageStepKeys(process.platform).forward,
      registerAccelerator: false,
      click: () => command('page-forward'),
    },
    {
      id: 'stacks-overview',
      label: 'All Tabs…',
      accelerator: OVERVIEW_SHORTCUT,
      registerAccelerator: false,
      click: () => command('overview'),
    },
  )

  const catchKeys = (contents: WebContents, owner = () => windowOf(contents)) =>
    contents.on('before-input-event', (event, input) => {
      // Ctrl+[Shift+]Tab opens the overview, which stays open when the keys go up, and steps
      // through it. A held key steps once: its repeats would race through the stacks.
      const step = overviewKeyFor(input)
      if (step) {
        event.preventDefault()
        if (!input.isAutoRepeat) command(`overview-${step}`, owner())
        return
      }
      // One page per press: a held key would run through them, loading each.
      const pageStep = pageStepFor(input, process.platform)
      if (pageStep) {
        event.preventDefault()
        if (!input.isAutoRepeat) command(pageStep, owner())
        return
      }
      if (isHeldRepeat(input, process.platform)) return event.preventDefault()
      const name = stackCommandFor(input, process.platform)
      if (name === null) return
      event.preventDefault()
      command(name, owner())
    })
  catchKeys(window.webContents)
  for (const popup of popups) providePageOverlay(window, ipc, popup, catchKeys)
  app.on('web-contents-created', (_event, contents) => {
    if (contents.session === browsingSession) catchKeys(contents)
  })
  everyWindow.handle(channels.outline, (value) => {
    if (typeof value !== 'string') throw new TypeError(`${channels.outline} expects a name`)
    const [name, ref] = value.replace(/^@/, '').split('/', 2)
    const stack = [...stacks.values()].find((s) => s.name === name)
    if (!stack && name === SYSTEM_STACK && system.size > 0) {
      const open = system.rows().filter((row) => ref === undefined || slug(row.title) === ref)
      return `${SYSTEM_TITLE}, opened by these commands:\n${open.map((row) => `${row.title}: ${row.url}`).join('\n')}`
    }
    if (!stack) return null
    if (stack.script) return `Tab @${name}: the result of a script, "${stack.script.title}".`
    return ref === undefined ? outline(stack) : pageOutline(stack, ref)
  })
  everyWindow.handle(channels.pages, (): StackPages[] => [
    ...(system.size === 0
      ? []
      : [{ ...systemPages(), rootTitle: SYSTEM_TITLE, rows: pageRefs(system.rows()) }]),
    ...byRecentUse()
      .filter((stack) => stack.name)
      .map((stack) => ({
        id: stack.id,
        name: stack.name!,
        rootTitle: rootTitle(stack),
        rows: pageRefs(rows(stack)),
        activeId: activeOf(stack),
      })),
  ])
  everyWindow.handle(channels.searchIndex, (): IndexedStack[] => [
    ...(system.size === 0
      ? []
      : [
          {
            id: SYSTEM_STACK,
            pages: system.rows().map(({ id, url, title }) => ({ id, url, title, topics: '' })),
          },
        ]),
    ...inOrder().map((stack) => {
      const pages = rows(stack)
      const topics = pageTopics(pages.map((page) => pageKey(page.url)))
      return {
        id: stack.id,
        pages: pages.map(({ id, url, title }, n) => ({ id, url, title, topics: topics[n] ?? '' })),
      }
    }),
  ])
  /** Goes to a page of an open stack, switching to the stack if needed; focuses the page. */
  const openPage = (stack: Stack, nodeId: number) => {
    if (isAsleep(stack)) return wake(stack)
    const own = windows.get(stack.id)
    if (!own) leaveSystem()
    if (!own && stack.id !== currentId) {
      makeCurrent(stack)
      const tabId = tabOfStack.get(stack.id)
      if (tabId !== undefined) tabs.activate(tabId)
    }
    // The shown page already is the one asked for: nothing to load (a load would reload it).
    if (!(tabOfStack.has(stack.id) && activeOf(stack) === nodeId)) goToNode(stack, nodeId)
    if (own) raise(own.window)
    tabs.focus(tabOfStack.get(stack.id)!)
    changed()
  }
  const parsePage = (
    channel: string,
    value: unknown,
  ): { system: SystemPageId } | { stack: LookedStack; nodeId: number } => {
    const { stackId, nodeId } = (value ?? {}) as { stackId?: unknown; nodeId?: unknown }
    if (stackId === SYSTEM_STACK) return { system: parseSystemNode(channel, nodeId) }
    const stack = typeof stackId === 'string' ? stacks.get(stackId) : undefined
    if (stack?.script && nodeId === SCRIPT_NODE) return { stack, nodeId }
    if (!stack || typeof nodeId !== 'number' || !stack.nodes[nodeId]) {
      throw new TypeError(`${channel} expects { stackId, nodeId } of an open tab's page`)
    }
    return { stack, nodeId }
  }
  ipc.handle(channels.openPage, (value) => {
    const target = parsePage(channels.openPage, value)
    if ('system' in target) showSystemPage(target.system)
    else openPage(target.stack, target.nodeId)
  })

  /** Reopens a closed stack from its record, on top of the list, at `pageId` or where it was. */
  const restoreStack = (stackId: string, pageId?: number) => {
    const stack = stackFromRecord(archive.closedProps(stackId), archive.pages(stackId))
    if (!stack) throw new TypeError(`${channels.restore}: that tab has no pages`)
    if (pageId !== undefined) stack.activeId = pageId
    prune(stack)
    if (stack.name !== null) stack.name = uniqueName(stack.name, takenNames(stack))
    switchTo(addStack(stack))
  }
  const parseRecord = (channel: string, value: unknown): string => {
    if (typeof value !== 'string' || archive.pages(value).length === 0) {
      throw new TypeError(`${channel} expects the id of a tab in the tab history`)
    }
    return value
  }
  const parseRecordedPage = (channel: string, value: unknown) => {
    const { stackId, pageId } = (value ?? {}) as { stackId?: unknown; pageId?: unknown }
    const key =
      typeof stackId === 'string' && typeof pageId === 'number' && Number.isSafeInteger(pageId)
        ? archive.keyOfPage(stackId, pageId)
        : null
    if (key === null) {
      throw new TypeError(`${channel} expects { stackId, pageId } of a page in the tab history`)
    }
    return { stackId: stackId as string, pageId: pageId as number, key }
  }
  const parseQuery = (channel: string, value: unknown): string => {
    if (typeof value !== 'string' || value.length > MAX_STACK_QUERY) {
      throw new TypeError(`${channel} expects a string of up to ${MAX_STACK_QUERY} characters`)
    }
    return value
  }
  ipc.handle(channels.history, (value) => archive.list(parseQuery(channels.history, value)))
  ipc.handle(channels.historyPages, (value) => {
    // A stack deleted meanwhile has no pages.
    if (typeof value !== 'string') throw new TypeError(`${channels.historyPages} expects an id`)
    return archive.pages(value)
  })
  ipc.handle(channels.historyPicture, (value) =>
    pagePicture(parseRecordedPage(channels.historyPicture, value).key),
  )
  everyWindow.handle(channels.historyCovers, (value): StackCover[] => {
    // A stack deleted meanwhile has none.
    if (typeof value !== 'string') throw new TypeError(`${channels.historyCovers} expects an id`)
    const pages = archive.pageKeys(value)
    const covers: StackCover[] = []
    for (const { id, url, key } of pages) {
      const picture = pagePicture(key)
      if (picture !== null) covers.push({ id, url, picture })
      if (covers.length === MAX_COVERS) return covers
    }
    const pictured = new Set(covers.map((cover) => cover.id))
    const bare = pages.filter((page) => !pictured.has(page.id))
    return [
      ...covers,
      ...bare
        .slice(0, MAX_COVERS - covers.length)
        .map(({ id, url }) => ({ id, url, picture: null })),
    ]
  })
  let summarizing = false
  // Only the user's click on Write summaries gets here (ADR 0030).
  ipc.handle(channels.summarizeHistory, async (value) => {
    if (
      !Array.isArray(value) ||
      value.length > MAX_SUMMARIZED_STACKS ||
      !value.every((id): id is string => typeof id === 'string')
    ) {
      throw new TypeError(
        `${channels.summarizeHistory} expects up to ${MAX_SUMMARIZED_STACKS} tab ids`,
      )
    }
    if (summarizing) throw new Error('Summaries are already being written.')
    summarizing = true
    try {
      const ids = [...new Set(value)]
      for (let at = 0; at < ids.length && archive.isOpen; at += SUMMARY_BATCH) {
        const { stacks: sources, store: keep } = archive.summarySources(
          ids.slice(at, at + SUMMARY_BATCH),
        )
        if (sources.length === 0) continue
        const answer = await complete({
          system: stackSummarySystem(browserLanguage()),
          text: stackSummaryPrompt(sources),
          signal: AbortSignal.timeout(SUMMARY_TIMEOUT_MS),
        })
        const written = parseStackSummaries(answer.text, sources.length)
        record(() => keep(new Map([...written].map(([n, text]) => [sources[n - 1]!.id, text]))))
        publish()
      }
    } finally {
      summarizing = false
    }
  })
  ipc.handle(channels.restore, (value) => {
    const stackId = parseRecord(channels.restore, value)
    const open = stacks.get(stackId)
    if (open) switchTo(open)
    else restoreStack(stackId)
  })
  /** Opens a recorded page in its stack, reopening whichever of the two was closed. */
  const openRecorded = (stackId: string, pageId: number) => {
    const open = stacks.get(stackId)
    if (!open) return restoreStack(stackId, pageId)
    if (!reopenNode(open, archive.pages(stackId), pageId)) {
      throw new TypeError(`${channels.restorePage}: that page can't be opened in its tab`)
    }
    // The navigation prunes a full stack once the page is its active one.
    openPage(open, pageId)
  }
  ipc.handle(channels.restorePage, (value) => {
    const { stackId, pageId } = parseRecordedPage(channels.restorePage, value)
    openRecorded(stackId, pageId)
  })
  ipc.handle(channels.openVisited, (value): boolean => {
    if (typeof value !== 'string') throw new TypeError(`${channels.openVisited} expects a URL`)
    const found = archive.findPage(pageKey(value))
    if (!found) return false
    try {
      openRecorded(found.stackId, found.pageId)
      return true
    } catch (error) {
      // The page must open even when its stack's record is damaged.
      console.error('Could not reopen the tab of a visited page', error)
      return false
    }
  })
  ipc.handle(channels.deleteRecord, (value) => {
    if (!archive.delete(parseRecord(channels.deleteRecord, value))) {
      throw new TypeError(`${channels.deleteRecord} expects a closed tab`)
    }
    publish()
  })
  everyWindow.handle(channels.requestHistory, (value) =>
    ipc.send(channels.openHistory, parseQuery(channels.requestHistory, value)),
  )

  scriptTabs = {
    show(guest, replace, saved) {
      const known = replace === undefined ? undefined : stacks.get(replace)
      const old = known?.script && tabOfStack.get(known.id)
      const stack = known?.script ? known : addStack()
      stack.script = { title: guest.title, ...(saved && { saved }) }
      stack.name ??= uniqueName(slug(guest.title) || 'script', takenNames(stack))
      const tabId = tabs.createGuest(guest)
      bind(stack, tabId)
      catchKeys(guest.view.webContents)
      showOverview(browserWindow, false)
      leaveSystem()
      makeCurrent(stack)
      tabs.activate(tabId)
      if (typeof old === 'number') {
        stackOfTab.delete(old)
        tabs.close(old)
      }
      // What is being typed in the prompt goes on; a hidden page must not keep the keyboard.
      if (!window.webContents.isFocused()) tabs.focus(tabId)
      changed()
      return stack.id
    },
    setSaved(id, saved) {
      const script = stacks.get(id)?.script
      if (!script) return
      if (saved) script.saved = saved
      else delete script.saved
      changed()
    },
    close(id) {
      const stack = stacks.get(id)
      if (stack?.script) closeAndSwitch(stack)
    },
    open(url, background = false) {
      const stack = addStack()
      if (!background) makeCurrent(stack)
      const tabId = tabs.create({ activate: !background, url, transition: 'link' })
      bind(stack, tabId)
      if (!background) tabs.focus(tabId)
      changed()
    },
  }

  for (const stack of stacks.values()) outgrowSearch(stack, takenNames(stack))

  // Stacks open now are recorded, those only the record thinks are open are closed there.
  record(() => {
    archive.closeMissing(new Set(stacks.keys()))
    archive.sync(stacks.values(), Date.now())
  })

  // Restore: only the current stack gets a tab now, at its active page. Without one, a new
  // stack opens at the home page.
  const restored = current()
  if (restored && restored.activeId !== null) switchTo(restored)
  else if (home !== null) openNewStack()
  if (spareTimer === null) scheduleSpare()
}
