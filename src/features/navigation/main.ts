import { randomUUID } from 'node:crypto'
import { WebContentsView, type BrowserWindow, type WebContents } from 'electron'
import type { MainContext } from '../../app/main/features'
import type { ChromeUiIpc } from '../../app/main/ipc'
import { secureWebPreferences } from '../../app/main/security'
import { nextZoomFactor, zoomWithWheel } from '../../app/main/zoom'
import {
  channels,
  type NavigationState,
  type PageInsets,
  type PageProblem,
  type ZoomStep,
} from './ipc'
import { followIcon } from './main/page-icon'
import { followSound } from './main/page-sound'
import { scriptSource } from './shared/icon-scripts'
import { BACK, watchLinks } from './shared/link-script'
import { isWebUrl, toUrl } from './shared/to-url'

const MAX_INSET = 4000
/** Isolated world of the script that watches links: the page neither sees nor changes it. */
const LINKS_WORLD_ID = 1011
/** The word that tells the script's requests for a page from a page's own for a window. */
const LINK_WORD = `antimony-${randomUUID()}`
/** Pages kept loaded in all tabs together, besides the one each tab shows (ADR 0054). */
export const MAX_KEPT = 8
/** Isolated world for the script that leaves full screen: the page neither sees nor changes it. */
const WORLD_ID = 1010
/** A page the user leaves is asked for a sign of life when nothing happened for this long… */
const LEAVE_MS = 1500
/** …and ended when it gives none for this long (ADR 0041). */
const ANSWER_MS = 2500

const ended = new WeakSet<WebContents>()

/** Whether this page's process was ended here because it was stuck: not a crash to report. */
export function endedOnPurpose(contents: WebContents): boolean {
  return ended.has(contents)
}

/** Keeps the end of this page's process out of the crash reports: whoever made the page tells why. */
export function endsOnPurpose(contents: WebContents): void {
  ended.add(contents)
}

/** Whether the page still runs scripts; one that waits for a slow server does. */
async function answers(contents: WebContents): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  // The frame's, as the webContents' own waits until the page has loaded.
  const answer = contents.mainFrame.executeJavaScript('0').then(
    () => true,
    () => true,
  )
  const silence = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), ANSWER_MS)
  })
  try {
    return await Promise.race([answer, silence])
  } finally {
    clearTimeout(timer)
  }
}

/** Controls for the page a window shows, for other features' main code (the agent, prompt). */
export interface PageControls {
  /** Loads typed text or a URL if `toUrl` accepts it; returns the URL, or null (nothing loaded). */
  load(input: string): string | null
  back(): void
  forward(): void
  reload(): void
  stop(): void
  /** Zooms the page one step in or out, or back to 100 %; `state().zoom` is the result. */
  zoom(step: ZoomStep): void
  state(): NavigationState
  /** Resolves when the page stops loading (or after `timeoutMs`): why the load failed, or null. */
  waitForLoad(timeoutMs: number): Promise<string | null>
  /**
   * Hides or shows the active tab's page view without changing its size, so another feature can
   * draw over the page area (prompt's field of view, stacks' overview). It stays hidden while
   * anyone (`by`) wants it hidden, also across tab switches.
   */
  setHidden(hidden: boolean, by: string): void
  /** The active tab's WebContents, or null without a tab, before its first load, or after it's gone. */
  contents(): WebContents | null
}

/**
 * A view that another feature made (the result of a script), shown as a tab. It isn't a web page:
 * no page events, no address, and `contents()` of its page area is null, so nothing that acts on
 * web pages reaches it.
 */
export interface Guest {
  view: WebContentsView
  title: string
  /** Reload was asked for. */
  reload(): void
}

/** The page area of a window besides the browser window; it shows one tab at a time. */
export interface WindowArea {
  /** The controls of the page shown here. */
  page: PageControls
  /** Shows the tab here, taking it from the window it was in. Unknown ids are ignored. */
  show(id: number): void
  /** Takes the tab out of the window, before that closes; the tab stays open. */
  release(): void
}

/** The page area of any window, the browser window's too, for what acts on the page shown there (find). */
export interface PageAreaView {
  window: BrowserWindow
  /** The IPC of the window's chrome UI. */
  ipc: ChromeUiIpc
  /** The browser window's; the others are windows of single stacks. */
  main: boolean
  /** What the assistant and the prompt of this window act on. */
  page: PageControls
  /** The id of the tab shown here, or null without one. */
  tabId(): number | null
  /** The page shown here, or null without one. */
  contents(): WebContents | null
  /** The view shown here that isn't a web page (`Guest`), or null. */
  guest(): WebContents | null
  /** False while the page is hidden (`setHidden`) or something else has the page area's place. */
  inView(): boolean
  /** Called after the area may have got another page, or none. One listener per subscriber. */
  onPageChanged(listener: () => void): void
}

/** What the user looks at: the page of the window that has, or last had, the focus. */
export interface Attended {
  tabId: number | null
  contents: WebContents | null
  window: BrowserWindow
}

/**
 * The tabs, for other features' main code (stacks). Ids are positive integers. "Active" is the tab
 * shown in the browser window.
 */
export interface TabControls {
  /** The active tab's id, or null with no tab. */
  active(): number | null
  /** The page being looked at, in whichever window. */
  attended(): Attended
  /**
   * Gives another window a page area: its chrome UI gets the navigation bridge, acting on the tab
   * shown there.
   */
  addWindow(window: BrowserWindow, ipc: ChromeUiIpc): WindowArea
  /** The tab whose page this is, or null. */
  idOf(contents: WebContents): number | null
  ids(): number[]
  /** Creates a tab, loading `url` (checked with `toUrl`) if given; returns its id. */
  create(options: { url?: string; activate: boolean; transition?: Transition }): number
  /** Creates a tab, not shown yet, for a view another feature made; closing the tab destroys it. */
  createGuest(guest: Guest): number
  /** Hides the view for good, as its process is gone; the chrome UI says why in its place. */
  endGuest(contents: WebContents): void
  /** Shows the tab in the page area (null: no tab, the placeholder shows). Unknown ids are ignored. */
  activate(id: number | null): void
  /** Closes the tab and destroys its page. Closing the active tab leaves no active tab. */
  close(id: number): void
  /** Loads a URL in a tab; false if the tab or the URL is invalid. */
  load(id: number, url: string, transition: Transition): boolean
  /** The tab's session history (Chromium's linear back/forward list), or null for an unknown tab. */
  entries(id: number): { urls: string[]; index: number } | null
  /**
   * Goes to an entry of the tab's session history, reported with transition back_forward: in place
   * within one document, else in a new page, and the one shown is kept.
   */
  goToIndex(id: number, index: number): void
  /**
   * Names the page the tab shows (stacks: its node). Another page of the tab kept under that name
   * is closed.
   */
  name(id: number, name: number): void
  /**
   * Shows the page of the tab with that name as it was left; false when it isn't loaded any more.
   * Reported as a navigation with transition back_forward, its title and a load.
   */
  showKept(id: number, name: number): boolean
  /** Closes the pages kept in the tab whose names don't pass. Not the one shown. */
  keepOnly(id: number, wanted: (name: number) => boolean): void
  /**
   * Creates a tab in the background that loads `url` (checked with `toUrl`), sized to the page
   * area. Its page events are held until it is first activated, then emitted in order after
   * `activated`, so nothing records it before it's shown. Returns its id, or null for a bad URL.
   */
  prepare(url: string): number | null
  /** How a prepared tab's load went; null once it was activated, or for an unknown tab. */
  prepared(id: number): 'loading' | 'loaded' | 'failed' | null
  /** Gives the tab's page keyboard focus. Unknown ids are ignored. */
  focus(id: number): void
  /** Whether a page of the tab plays sound and whether they are muted; null for an unknown tab. */
  audio(id: number): TabSound | null
  /** Mutes or unmutes the tab's pages; reported as an `audio` event. Unknown ids are ignored. */
  setMuted(id: number, muted: boolean): void
}

/** A tab's sound: `audible`, also while muted, may lag a couple of seconds behind silence. */
export interface TabAudio {
  audible: boolean
  muted: boolean
}

/** The same for all pages of the tab, with the name of the one heard if it isn't the one shown. */
export interface TabSound extends TabAudio {
  kept?: number
}

/**
 * Decides what back and forward mean (stacks: parent and last visited child in the tree).
 * `back`/`forward` return false when they don't handle the tab; Chromium's history is used then.
 */
export interface HistoryResolver {
  back(tabId: number): boolean
  forward(tabId: number): boolean
  canGoBack(tabId: number): boolean
  canGoForward(tabId: number): boolean
}

let controls: PageControls | null = null
let tabControls: TabControls | null = null
let resolver: HistoryResolver | null = null
let layoutPages: (() => void) | null = null
const pageAreas = new Set<PageAreaView>()
const areaListeners = new Set<(area: PageAreaView) => void>()

/** How a navigation of a tab started; history stores it with the visit. */
export type Transition = 'typed' | 'link' | 'back_forward' | 'assistant' | 'reload'

/**
 * How a navigation changed the tab's session history: a new entry, the current one replaced
 * (reload, replaceState, redirect to the same entry), or a move back or forward.
 */
export type EntryChange = 'new' | 'replaced' | 'back' | 'forward'

/** What happens in a tab's main frame, for other features' main code (history, stacks). */
export type PageEvent = { tabId: number } & (
  | /** A navigation committed (redirects already followed). `status` is the HTTP status, or ≤ 0. */
    {
      type: 'navigated'
      url: string
      status: number
      transition: Transition
      entry: EntryChange
    }
    /**
     * pushState, replaceState or a fragment change. `sinceInputMs`: time since the user (or the
     * assistant) last clicked, tapped or pressed a key in the page or went back/forward; null if never.
     */
  | { type: 'navigated-in-page'; url: string; sinceInputMs: number | null; entry: EntryChange }
  /** A main-frame load failed or was aborted before it committed. */
  | { type: 'failed' }
  | { type: 'title'; title: string }
  /** The page's own icon, a small PNG as a `data:` URL; at most once per loaded page. */
  | { type: 'icon'; image: string }
  | { type: 'loaded'; url: string }
  /** The page asked for a new window; the tab was created for it (`active`: it shows next, in the opener's window). */
  | { type: 'opened'; openerId: number; active: boolean }
  /** The page closed itself (`window.close()`); its tab is gone. `openerId`: whose pop-up it was. */
  | { type: 'closed'; openerId: number | null }
  /** The user or the assistant asked something of the active tab: an address, back, reload. */
  | { type: 'requested' }
  /** The tab became the active one ('' before its first page). */
  | { type: 'activated'; url: string }
  /** The user turned to a tab in another window than before; `loading`: a `loaded` follows. */
  | { type: 'attended'; url: string; title: string; loading: boolean }
  /** The tab started or stopped playing sound, or was muted or unmuted. */
  | ({ type: 'audio' } & TabAudio)
)

type Distribute<T> = T extends unknown ? Omit<T, 'tabId'> : never
type TabEvent = Distribute<PageEvent>

const pageListeners = new Set<(event: PageEvent) => void>()

/** Subscribes to the tabs' events; returns an unsubscribe function. */
export function onPageEvent(listener: (event: PageEvent) => void): () => void {
  pageListeners.add(listener)
  return () => pageListeners.delete(listener)
}

function emit(event: PageEvent) {
  for (const listener of pageListeners) {
    try {
      listener(event)
    } catch (error) {
      console.error('Page event listener failed', error)
    }
  }
}

/** The page controls of the browser window's active tab; null until navigation is registered. */
export function getPage(): PageControls | null {
  return controls
}

/** The tab controls; null until navigation is registered. */
export function getTabs(): TabControls | null {
  return tabControls
}

/**
 * Calls `listener` for the page area of every window: those there are and those opened later,
 * before their chrome UI loads, so it can register IPC for it.
 */
export function onPageArea(listener: (area: PageAreaView) => void): void {
  areaListeners.add(listener)
  pageAreas.forEach(listener)
}

/** The page area whose page or chrome UI this is, or null (a tab no window shows). */
export function pageAreaOf(contents: WebContents): PageAreaView | null {
  const areas = [...pageAreas]
  return (
    areas.find((area) => area.contents() === contents || area.window.webContents === contents) ??
    null
  )
}

/** The page area of the window with the focus, else the browser window's: where shortcuts act. */
export function focusedPageArea(): PageAreaView | null {
  const areas = [...pageAreas]
  return areas.find((area) => area.window.isFocused()) ?? areas.find((area) => area.main) ?? null
}

/**
 * To be called after the chrome UI's zoom changes: lays the page out again. The chrome UI reports
 * its insets again too, but not when it was zoomed in and back out before it drew.
 */
export function chromeUiZoomed(): void {
  layoutPages?.()
}

/** Lets another feature decide what back and forward mean; null restores Chromium's history. */
export function setHistoryResolver(value: HistoryResolver | null): void {
  resolver = value
}

function parseInsets(value: unknown): PageInsets {
  const sides = ['top', 'right', 'bottom', 'left'] as const
  if (typeof value !== 'object' || value === null) {
    throw new TypeError(`${channels.setInsets} expects { top, right, bottom, left }`)
  }
  const record = value as Record<string, unknown>
  const insets = { top: 0, right: 0, bottom: 0, left: 0 }
  for (const side of sides) {
    const n = record[side]
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > MAX_INSET) {
      throw new TypeError(`${channels.setInsets}: ${side} must be a number from 0 to ${MAX_INSET}`)
    }
    insets[side] = Math.round(n)
  }
  return insets
}

function parseZoomStep(value: unknown): ZoomStep {
  if (value !== 1 && value !== -1 && value !== 0) {
    throw new TypeError(`${channels.zoom} expects 1, -1 or 0`)
  }
  return value
}

const sameInsets = (a: PageInsets, b: PageInsets) =>
  a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left

/** A window's page area: shows its active tab where its chrome UI says. */
interface Area {
  window: BrowserWindow
  ipc: ChromeUiIpc
  active: Tab | null
  /** The page whose view is in the window. */
  attached: Page | null
  /** Who has the page view hidden (`setHidden`): in the window but not drawn. */
  hiddenBy: Set<string>
  /**
   * Reported by the chrome UI when it mounts, before a page can be loaded. In its CSS pixels:
   * times its zoom factor, they're window pixels.
   */
  insets: PageInsets
  /** The window's size when they were reported. */
  insetsFor: string
  /** Who wants to know of another page here (`PageAreaView`). */
  pageListeners: Set<() => void>
  view: PageAreaView | null
}

/** A loaded page of a tab: the one it shows, or one kept as the user left it (ADR 0054). */
interface Page {
  view: WebContentsView
  contents: WebContents
  /** Whether it plays sound, muted or not. */
  audible: () => boolean
  /** What stacks calls it (`TabControls.name`). */
  name: number | null
  /** A navigation has committed in it. */
  arrived: boolean
  /** The HTTP status it arrived with. */
  status: number
  /** Set when a navigation is started here, read when it commits; anything else is a link. */
  pending: Transition | null
  /** Last click, tap or key press in the page. Scrolling and mouse moves don't count. */
  lastInputAt: number | null
  /** Session history index after the last reported navigation. */
  index: number
  /** Which document each session history entry belongs to, as far as known. */
  documents: number[]
  /** Shown instead of the page (`unresponsive`: under it) until a page commits. */
  problem: PageProblem | null
  /** Runs while a navigation started here has neither committed nor failed (`start`). */
  leaving: ReturnType<typeof setTimeout> | null
  /** What to do once the stuck page is gone (`endPage`). */
  afterEnd: (() => void) | null
}

interface Tab {
  id: number
  page: Page
  /** Pages the user left, the last one at the end. */
  kept: Page[]
  /** The kept page that stays in view until the tab's new one arrives. */
  before: Page | null
  /** `page`'s. */
  readonly view: WebContentsView
  readonly contents: WebContents
  readonly problem: PageProblem | null
  /** A page was loaded: the view covers the page area while the tab is active. */
  hasPage: boolean
  /** Prepared and not yet activated: its events wait here (`prepare`). */
  held: TabEvent[] | null
  /** A prepared tab's load: failed stays failed (also when its renderer goes away). */
  preparedState: 'loading' | 'loaded' | 'failed'
  /** The page gets the keyboard when it is back. */
  refocus: boolean
  muted: boolean
  /** Something in the page (a video, say) fills the screen: the view covers the whole window. */
  fullScreen: boolean
  /** Not a web page but a view another feature made; `gone`: its process has ended. */
  guest: (Guest & { gone: boolean }) | null
}

const sameDocument = (a: string, b: string) => a.split('#')[0] === b.split('#')[0]

const empty: NavigationState = {
  url: '',
  title: '',
  loading: false,
  canGoBack: false,
  canGoForward: false,
  zoom: 1,
  covered: false,
}

export function register({ window, browsingSession, ipc }: MainContext): void {
  pageAreas.clear()
  const tabs = new Map<number, Tab>()
  let nextDocument = 1
  let nextId = 1
  const newArea = (areaWindow: BrowserWindow, areaIpc: ChromeUiIpc): Area => ({
    window: areaWindow,
    ipc: areaIpc,
    active: null,
    attached: null,
    hiddenBy: new Set(),
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
    insetsFor: '',
    pageListeners: new Set(),
    view: null,
  })
  /** The browser window's area; the others belong to windows of single stacks. */
  const main = newArea(window, ipc)
  const areas = new Set([main])
  /** The area of the window that has, or last had, the focus. */
  let attended = main

  const bounds = ({ window: areaWindow, insets, active }: Area) => {
    const [width = 0, height = 0] = areaWindow.getContentSize()
    if (active?.fullScreen) return { x: 0, y: 0, width, height }
    const zoom = areaWindow.webContents.getZoomFactor()
    const [top, right, bottom, left] = [insets.top, insets.right, insets.bottom, insets.left].map(
      (inset) => Math.round(inset * zoom),
    ) as [number, number, number, number]
    return {
      x: left,
      y: top,
      width: Math.max(0, width - left - right),
      height: Math.max(0, height - top - bottom),
    }
  }
  /** Sizes the shown view and the prepared ones, so they don't reflow when shown. */
  const layout = (area: Area) => {
    const prepared =
      area === main
        ? [...tabs.values()].filter((tab) => tab.held && tab.page !== area.attached)
        : []
    if (!area.attached && prepared.length === 0) return
    const box = bounds(area)
    area.attached?.view.setBounds(box)
    for (const tab of prepared) tab.view.setBounds(box)
  }
  layoutPages = () => areas.forEach(layout)

  /** The page of the tab to be seen: the one before, until the new one has something to show. */
  const inSight = ({ page, before }: Tab) =>
    before && !page.arrived && !page.problem ? before : page

  /** Ends what fills the screen in the tab's page; the window goes back along with it. */
  const leaveFullScreen = (tab: Tab | null, page = tab && inSight(tab)) => {
    if (!tab?.fullScreen) return
    tab.fullScreen = false
    // It can't take the window back with it any more.
    if (page!.contents.isDestroyed()) return areaOf(tab)?.window.setFullScreen(false)
    const code = 'document.exitFullscreen()'
    // It fails when the page is gone or has just left by itself.
    page!.contents.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code }]).catch(() => {})
    areas.forEach(layout)
  }

  /** Puts the active tab's view in the window if it has a page; the placeholder shows otherwise. */
  const attach = (area: Area) => {
    const wanted = area.active?.hasPage ? inSight(area.active) : null
    if (area.attached === wanted) return
    if (area.attached) area.window.contentView.removeChildView(area.attached.view)
    area.attached = wanted
    if (wanted) {
      // Under a popup over the page (stacks).
      area.window.contentView.addChildView(wanted.view, 0)
      wanted.view.setVisible(inView(area))
      layout(area)
    }
  }
  /** The page view is hidden on request, or because the chrome UI says why there is no page. */
  const inView = (area: Area) => {
    const problem = area.active?.problem
    if (area.active?.guest?.gone) return false
    return area.hiddenBy.size === 0 && (!problem || problem.kind === 'unresponsive')
  }
  /** Something of the chrome UI is there instead: over the page, or its system pages, which leave the page no room. */
  const covered = (area: Area) => {
    const { width, height } = bounds(area)
    return area.hiddenBy.size > 0 || width === 0 || height === 0
  }
  /** The area that shows the tab. */
  const areaOf = (tab: Tab) => [...areas].find((area) => area.active === tab)

  const live = (tab: Tab | null): tab is Tab =>
    tab !== null && tab.hasPage && !tab.contents.isDestroyed()

  /** The tab's load failed after another page, which is still in its session history. */
  const failedOver = (tab: Tab) =>
    tab.problem?.kind === 'load' &&
    (tab.before !== null ||
      (tab.page.index >= 0 && tab.contents.navigationHistory.getActiveIndex() !== tab.page.index))

  const state = (area: Area): NavigationState => {
    const tab = area.active
    if (!live(tab)) return { ...empty, covered: covered(area) }
    if (tab.guest) {
      const { title } = tab.guest
      const zoom = tab.contents.getZoomFactor()
      return { ...empty, title, zoom, covered: covered(area), guest: true }
    }
    const history = tab.contents.navigationHistory
    const seen = inSight(tab).contents
    return {
      url: tab.contents.getURL() || seen.getURL(),
      title: tab.contents.getTitle() || seen.getTitle(),
      loading: tab.contents.isLoading(),
      canGoBack: failedOver(tab) || (resolver ? resolver.canGoBack(tab.id) : history.canGoBack()),
      canGoForward: resolver ? resolver.canGoForward(tab.id) : history.canGoForward(),
      zoom: tab.contents.getZoomFactor(),
      covered: covered(area),
      ...(tab.problem && { problem: tab.problem }),
    }
  }
  const publish = (area: Area) => {
    area.ipc.send(channels.stateChanged, state(area))
    area.pageListeners.forEach((listener) => listener())
  }

  /** Does `change`, and tells the chrome UI when it covers or uncovers the page. */
  const publishCover = (area: Area, change: () => void) => {
    const before = covered(area)
    change()
    if (covered(area) !== before) publish(area)
  }
  /** Pages of one site share their zoom, in every window. */
  const publishZoom = () => areas.forEach(publish)

  const setProblem = (tab: Tab, problem: PageProblem | null) => {
    if (!tab.problem && !problem) return
    tab.page.problem = problem
    const area = areaOf(tab)
    if (!area) return
    attach(area)
    const shown = inView(area)
    if (!shown && tab.contents.isFocused()) {
      tab.refocus = true
      area.window.webContents.focus()
    }
    area.attached?.view.setVisible(shown)
    if (!problem && tab.refocus) tab.contents.focus()
    if (!problem) tab.refocus = false
    publish(area)
  }

  const arrived = (page: Page) => {
    if (page.leaving) clearTimeout(page.leaving)
    page.leaving = null
  }

  const allPages = () => [...tabs.values()].flatMap((tab) => [tab.page, ...tab.kept])

  /** Ends the process of a stuck page, then does `next`. Pages that share the process go too. */
  const endPage = (page: Page, next: (() => void) | null) => {
    arrived(page)
    page.afterEnd = next
    const pid = page.contents.getOSProcessId()
    for (const { contents } of allPages()) {
      if (!contents.isDestroyed() && contents.getOSProcessId() === pid) ended.add(contents)
    }
    page.contents.forcefullyCrashRenderer()
  }

  /**
   * Starts a navigation. A page in an endless loop never lets go of its view: if nothing happens
   * and it gives no sign of life, it is ended and the navigation starts again (ADR 0041).
   */
  const start = (page: Page, navigate: () => void) => {
    arrived(page)
    navigate()
    const { contents } = page
    const timer = setTimeout(() => {
      if (contents.isDestroyed() || contents.isCrashed()) return
      void answers(contents).then((alive) => {
        // Another navigation was started, or this one arrived meanwhile.
        if (alive || page.leaving !== timer || contents.isDestroyed()) return
        endPage(page, () => start(page, navigate))
      })
    }, LEAVE_MS)
    page.leaving = timer
  }

  /** Closes a page that isn't the tab's shown one (any more). */
  const closePage = (tab: Tab, page: Page) => {
    tab.kept = tab.kept.filter((other) => other !== page)
    arrived(page)
    if (tab.before === page) {
      tab.before = null
      const area = areaOf(tab)
      if (area) attach(area)
    }
    if (!page.contents.isDestroyed()) {
      ;(page.contents as WebContents & { close?: () => void }).close?.()
    }
  }

  /** The same for a page that may have been heard. */
  const closeKept = (tab: Tab, page: Page) => {
    const heard = page.audible()
    closePage(tab, page)
    if (!heard) return
    emit({ tabId: tab.id, type: 'audio', audible: audibleIn(tab) !== undefined, muted: tab.muted })
  }

  /** Closes the pages left longest ago beyond `MAX_KEPT`; those that play sound last. */
  const limitKept = () => {
    const kept = [...tabs.values()].flatMap((tab) =>
      tab.kept.filter((page) => page !== tab.before).map((page) => ({ tab, page })),
    )
    const spare = kept.length - MAX_KEPT
    if (spare <= 0) return
    const order = (page: Page) => Number(page.audible()) * Number.MAX_SAFE_INTEGER + leftAt(page)
    kept
      .sort((a, b) => order(a.page) - order(b.page))
      .slice(0, spare)
      .forEach(({ tab, page }) => closeKept(tab, page))
  }
  let leaves = 0
  const left = new WeakMap<Page, number>()
  const leftAt = (page: Page) => left.get(page) ?? 0

  /** Sets the tab's page aside as it is; a stuck one isn't worth it and is ended (ADR 0041). */
  const keep = (tab: Tab, page: Page) => {
    arrived(page)
    left.set(page, ++leaves)
    tab.kept.push(page)
    void answers(page.contents).then((alive) => {
      if (alive || !tab.kept.includes(page) || page.contents.isDestroyed()) return
      endPage(page, null)
    })
  }

  /** Something to come back to: not a page that never came, failed or crashed. */
  const worthKeeping = (tab: Tab) =>
    tab.page.arrived &&
    !tab.guest &&
    !tab.held &&
    (!tab.problem || tab.problem.kind === 'unresponsive')

  /**
   * Gives the tab a new page, which shows once it arrives; until then the one before stays in
   * view, and it is kept after that.
   */
  const addPage = (tab: Tab, popup?: WebContents): Page => {
    const from = tab.page
    const page = createPage(tab, popup)
    page.view.setBounds(bounds(areaOf(tab) ?? main))
    if (tab.muted) page.contents.setAudioMuted(true)
    tab.page = page
    if (from.arrived) {
      keep(tab, from)
      tab.before = from
    } else {
      // It never came: the page before it still is the one in view.
      closePage(tab, from)
      emit({ tabId: tab.id, type: 'failed' })
    }
    const area = areaOf(tab)
    if (area) {
      attach(area)
      publish(area)
    }
    return page
  }

  /** The tab's new page has arrived: it takes the place of the one before. */
  const settle = (tab: Tab) => {
    const { before } = tab
    if (!before) return
    leaveFullScreen(tab, before)
    tab.before = null
    const area = areaOf(tab)
    const focused = !before.contents.isDestroyed() && before.contents.isFocused()
    if (area) {
      attach(area)
      if (focused || tab.refocus) tab.contents.focus()
    }
    tab.refocus = false
    limitKept()
  }

  /** Nothing came of the tab's new page (a download, a stop): the one before is its page again. */
  const giveUp = (tab: Tab) => {
    const { page, before } = tab
    if (!before || page.arrived) return
    tab.page = before
    tab.kept = tab.kept.filter((other) => other !== before)
    tab.before = null
    closePage(tab, page)
    emit({ tabId: tab.id, type: 'failed' })
    const area = areaOf(tab)
    if (!area) return
    attach(area)
    area.attached?.view.setVisible(inView(area))
    if (tab.refocus) before.contents.focus()
    tab.refocus = false
    publish(area)
  }

  /** Shows a kept page as it was left. Told like a navigation, as that is what it is to the user. */
  const showKept = (tab: Tab, page: Page) => {
    leaveFullScreen(tab)
    const from = tab.page
    const seen = inSight(tab).contents
    const focused = tab.refocus || (!seen.isDestroyed() && seen.isFocused())
    tab.refocus = false
    tab.kept = tab.kept.filter((other) => other !== page)
    tab.before = null
    tab.page = page
    if (from.contents.isDestroyed()) arrived(from)
    else if (from.arrived && (!from.problem || from.problem.kind === 'unresponsive'))
      keep(tab, from)
    else closePage(tab, from)
    const area = areaOf(tab)
    if (area) {
      attach(area)
      area.attached?.view.setVisible(inView(area))
      // The view that left keeps the focus, and no page would see the keys.
      if (focused) page.contents.focus()
    }
    const { contents, status } = page
    const url = contents.getURL()
    const told = { url, status, transition: 'back_forward' as const, entry: 'back' as const }
    emit({ tabId: tab.id, type: 'navigated', ...told })
    emit({ tabId: tab.id, type: 'title', title: contents.getTitle() })
    if (!contents.isLoading()) emit({ tabId: tab.id, type: 'loaded', url })
    limitKept()
    if (area) publish(area)
  }

  const load = (tab: Tab, url: string, options?: Electron.LoadURLOptions) => {
    tab.hasPage = true
    const area = areaOf(tab)
    if (area) attach(area)
    tab.contents.loadURL(url, options).catch((error: unknown) => {
      console.warn(`Failed to load ${url}`, error)
    })
  }

  const open = (tab: Tab, input: string, transition: Transition) => {
    const url = toUrl(input)
    if (url === null) return null
    if (tab === main.active) emit({ tabId: tab.id, type: 'requested' })
    // The same page again, or a place in it, needs no page of its own.
    const again = tab.page.arrived && sameDocument(tab.contents.getURL(), url)
    const page = tab.before || (worthKeeping(tab) && !again) ? addPage(tab) : tab.page
    start(page, () => {
      page.pending = transition
      load(tab, url)
    })
    return url
  }

  /** Tells what the user looks at, after they turned to another window (or it got another tab). */
  const emitAttended = () => {
    const tab = attended.active
    if (!live(tab) || tab.guest) return
    const { contents } = tab
    emit({
      tabId: tab.id,
      type: 'attended',
      url: contents.getURL(),
      title: contents.getTitle(),
      loading: contents.isLoading(),
    })
  }

  const show = (area: Area, tab: Tab | null) => {
    if (area.active === tab) return
    leaveFullScreen(area.active)
    leaveFullScreen(tab)
    // A view is in one window at a time.
    const from = tab && areaOf(tab)
    if (from) {
      from.active = null
      attach(from)
      publish(from)
    }
    area.active = tab
    attach(area)
    if (tab && area === main) {
      emit({
        tabId: tab.id,
        type: 'activated',
        url: live(tab) && !tab.guest ? tab.contents.getURL() : '',
      })
    } else if (area === attended) emitAttended()
    // A prepared tab is shown: what happened in it in the background is reported now.
    if (tab?.held) {
      const held = tab.held
      tab.held = null
      for (const event of held) emit({ ...event, tabId: tab.id } as PageEvent)
    }
    publish(area)
  }
  const activate = (tab: Tab | null) => show(main, tab)

  const newPage = (view: WebContentsView): Page => ({
    view,
    contents: view.webContents,
    audible: () => false,
    name: null,
    arrived: false,
    status: 200,
    pending: null,
    lastInputAt: null,
    index: -1,
    documents: [],
    problem: null,
    leaving: null,
    afterEnd: null,
  })
  /** What every kind of tab starts with. */
  const newTab = (makePage: (tab: Tab) => Page): Tab => {
    const tab: Omit<Tab, 'page'> & { page?: Page } = {
      id: nextId++,
      kept: [],
      before: null,
      get view() {
        return this.page!.view
      },
      get contents() {
        return this.page!.contents
      },
      get problem() {
        return this.page!.problem
      },
      hasPage: false,
      held: null,
      preparedState: 'loading',
      refocus: false,
      muted: false,
      fullScreen: false,
      guest: null,
    }
    const made = tab as Tab
    made.page = makePage(made)
    tabs.set(made.id, made)
    return made
  }

  /** `popup`: the page Chromium already made for a pop-up, and the tab whose page opened it. */
  const createTab = (popup?: { contents: WebContents; openerId: number }): Tab =>
    newTab((tab) => createPage(tab, popup?.contents, popup?.openerId))

  const audibleIn = (tab: Tab) => [tab.page, ...tab.kept].find((page) => page.audible())

  /** `popup`: the page Chromium already made. */
  const createPage = (tab: Tab, popup?: WebContents, openerId?: number): Page => {
    const view = new WebContentsView({
      ...(popup && { webContents: popup }),
      webPreferences: { ...secureWebPreferences, session: browsingSession },
    })
    const page = newPage(view)
    const { contents } = page
    /** What happens in a kept page is its own matter until it shows again. */
    const shown = () => tab.page === page
    const tell = (event: TabEvent) => {
      if (!tab.held) return emit({ ...event, tabId: tab.id } as PageEvent)
      tab.held.push(event)
      if (event.type === 'failed') tab.preparedState = 'failed'
      else if (event.type === 'loaded' && tab.preparedState === 'loading') {
        tab.preparedState = 'loaded'
      }
    }
    const send = (event: TabEvent) => {
      if (shown()) tell(event)
    }
    const sound = followSound(contents, () => {
      if (!tabs.has(tab.id) || contents.isDestroyed()) return
      tell({ type: 'audio', audible: audibleIn(tab) !== undefined, muted: tab.muted })
    })
    page.audible = sound.audible
    contents.on('render-process-gone', (_event, { reason }) => {
      sound.gone()
      if (shown()) tab.preparedState = 'failed'
      arrived(page)
      const next = page.afterEnd
      page.afterEnd = null
      // Not while Chromium is still handling it; feedback asks `endedOnPurpose` meanwhile.
      setTimeout(() => {
        ended.delete(contents)
        // Nothing is left of a kept page: it loads again when it is wanted.
        if (!shown()) closeKept(tab, page)
        else if (next && !contents.isDestroyed()) next()
      })
      if (shown() && !next && reason !== 'clean-exit') {
        setProblem(tab, { kind: 'crashed', url: contents.getURL() })
      }
    })
    contents.on('unresponsive', () => {
      if (shown() && !tab.problem) {
        setProblem(tab, { kind: 'unresponsive', url: contents.getURL() })
      }
    })
    contents.on('responsive', () => {
      // Also comes while Chromium starts the ended page's new process; touching the page view then
      // crashes the whole browser.
      setTimeout(() => {
        if (page.problem?.kind !== 'unresponsive' || contents.isDestroyed()) return
        if (shown()) setProblem(tab, null)
        else page.problem = null
      })
    })
    // Electron makes the window full screen along with the page, and back.
    const fillScreen = (fullScreen: boolean) => {
      if (inSight(tab) !== page) return
      tab.fullScreen = fullScreen
      const area = areaOf(tab)
      if (area) layout(area)
    }
    contents.on('enter-html-full-screen', () => fillScreen(true))
    contents.on('leave-html-full-screen', () => fillScreen(false))
    const publishIfActive = () => {
      if (!shown()) return
      const area = areaOf(tab)
      if (area) publish(area)
    }

    const guard = (event: Electron.Event<{ url: string }>) => {
      if (!isWebUrl(event.url)) event.preventDefault()
    }
    zoomWithWheel(contents, publishZoom)
    contents.on('will-navigate', guard)
    contents.on('will-redirect', guard)
    contents.on('input-event', (_event, input) => {
      if (['mouseDown', 'rawKeyDown', 'keyDown', 'gestureTap'].includes(input.type)) {
        page.lastInputAt = Date.now()
      }
    })
    contents.on('dom-ready', () => {
      const code = scriptSource(watchLinks, { word: LINK_WORD, back: BACK })
      contents.executeJavaScriptInIsolatedWorld(LINKS_WORLD_ID, [{ code }]).catch(() => {})
    })

    /** A plain link was clicked: its page comes in this one's place, and this one is kept. */
    const followLink = (
      url: string,
      referrer: Electron.Referrer,
      back: boolean,
    ): Electron.WindowOpenHandlerResponse => {
      if (back && shown()) resolver?.back(tab.id)
      // The page may be the one still in view while another is on its way, but not one further back.
      if (back || !isWebUrl(url) || inSight(tab) !== page) return { action: 'deny' }
      const createWindow = (options: Electron.BrowserWindowConstructorOptions) => {
        const { webContents: made } = options as { webContents?: WebContents }
        const next = addPage(tab, made)
        let asked = made !== undefined
        start(next, () => {
          next.pending = 'link'
          // Chromium loads the page it made by itself.
          if (!asked) load(tab, url, { httpReferrer: referrer })
          asked = false
        })
        return next.contents
      }
      // Not closed along with the page it came from, which is kept only for a while.
      return { action: 'allow', createWindow, outlivesOpener: true }
    }

    // Links that ask for a new window (target=_blank, window.open, Ctrl/middle-click) open a tab.
    contents.setWindowOpenHandler(({ url, referrer, postBody, disposition, features }) => {
      const asked = features.split(',').find((feature) => feature.startsWith(`${LINK_WORD}=`))
      if (asked) return followLink(url, referrer, asked.endsWith(`=${BACK}`))
      // A script may open an empty pop-up first and send it to its address later.
      if (!isWebUrl(url) && url !== 'about:blank') return { action: 'deny' }
      const createWindow = (options: Electron.BrowserWindowConstructorOptions) => {
        // Chromium's own page for the pop-up, linked with this one through `window.opener`, which
        // sign-in pop-ups answer through (ADR 0049). There is none for links without that link.
        const { webContents: popup } = options as { webContents?: WebContents }
        const opened = createTab(popup && { contents: popup, openerId: tab.id })
        opened.page.pending = 'link'
        const shown = disposition !== 'background-tab'
        emit({ tabId: opened.id, type: 'opened', openerId: tab.id, active: shown })
        if (popup) opened.hasPage = true
        else {
          load(opened, url, {
            httpReferrer: referrer,
            ...(postBody && {
              postData: postBody.data,
              extraHeaders: `Content-Type: ${postBody.contentType}`,
            }),
          })
        }
        // In the window the link is in.
        if (shown) show(areaOf(tab) ?? main, opened)
        return opened.contents
      }
      // Not closed along with the page it came from, which is kept only for a while.
      return { action: 'allow', createWindow, outlivesOpener: true }
    })
    // Only the page itself (`window.close()`) or the end of the app does this to a tab still here.
    contents.once('destroyed', () => {
      if (!tabs.has(tab.id) || window.isDestroyed()) return
      if (!shown()) return closeKept(tab, page)
      // Pages opened by a link may close themselves too: the one left last is there again.
      const last = tab.kept.at(-1)
      if (last) return showKept(tab, last)
      closeTab(tab)
      emit({ tabId: tab.id, type: 'closed', openerId: openerId ?? null })
    })

    /** How the session history changed since the last navigation reported. */
    const entryChange = (): EntryChange => {
      const history = contents.navigationHistory
      const index = history.getActiveIndex()
      const previous = page.index
      page.index = index
      if (index < previous) return 'back'
      if (index === previous) return 'replaced'
      return page.pending === 'back_forward' ? 'forward' : 'new'
    }

    const icon = followIcon(contents, (image) => send({ type: 'icon', image }))
    contents.on('did-navigate', (_event, url: string, status: number) => {
      icon.anotherPage()
      sound.gone()
      arrived(page)
      // The page in view went on by itself (a form, say) before the tab's new one came.
      if (tab.before === page) giveUp(tab)
      const entry = entryChange()
      const moved = entry === 'back' || entry === 'forward'
      const transition = page.pending ?? (moved ? 'back_forward' : 'link')
      page.pending = null
      page.status = status
      // A reload and a move to a known entry keep the entry's document, for Chromium too.
      if (!moved && transition !== 'reload') {
        page.documents.length = Math.min(page.documents.length, Math.max(0, page.index))
        page.documents[page.index] = nextDocument++
      } else page.documents[page.index] ??= nextDocument++
      if (!shown()) return
      const first = !page.arrived
      page.arrived = true
      if (first) settle(tab)
      send({ type: 'navigated', url, status, transition, entry })
      setProblem(tab, null)
      publishIfActive()
    })
    contents.on('did-fail-load', (_event, code, error, url, isMainFrame: boolean) => {
      if (!isMainFrame) return
      page.pending = null
      arrived(page)
      send({ type: 'failed' })
      // -3 is a load another navigation replaced or the user stopped, not an error.
      if (code !== -3 && shown()) setProblem(tab, { kind: 'load', url, code, error })
    })
    contents.on('did-navigate-in-page', (_event, url: string, isMainFrame: boolean) => {
      if (!isMainFrame) return
      arrived(page)
      const from = page.documents[page.index]
      const entry = entryChange()
      if (entry === 'new')
        page.documents.length = Math.min(page.documents.length, Math.max(0, page.index))
      if (from !== undefined) page.documents[page.index] = from
      // Back/forward between entries of the same document doesn't commit a new navigation.
      if (page.pending === 'back_forward') {
        page.pending = null
        page.lastInputAt = Date.now()
      }
      send({
        type: 'navigated-in-page',
        url,
        sinceInputMs: page.lastInputAt === null ? null : Date.now() - page.lastInputAt,
        entry,
      })
      publishIfActive()
    })
    contents.on('page-title-updated', (_event, title: string) => {
      send({ type: 'title', title })
      publishIfActive()
    })
    contents.on('did-start-loading', publishIfActive)
    contents.on('did-stop-loading', () => {
      send({ type: 'loaded', url: contents.getURL() })
      icon.loaded()
      publishIfActive()
      // A download or an answer without a page: nothing arrives in this view.
      setTimeout(() => {
        if (!shown() || page.arrived || page.problem || contents.isDestroyed()) return
        if (!contents.isLoading()) giveUp(tab)
      })
    })
    return page
  }

  const createGuest = (guest: Guest): Tab => {
    const tab = newTab(() => newPage(guest.view))
    tab.hasPage = true
    tab.guest = { ...guest, gone: false }
    zoomWithWheel(tab.contents, publishZoom)
    tab.contents.once('destroyed', () => {
      if (!tabs.has(tab.id) || window.isDestroyed()) return
      closeTab(tab)
      emit({ tabId: tab.id, type: 'closed', openerId: null })
    })
    return tab
  }

  const closeTab = (tab: Tab) => {
    const area = areaOf(tab)
    if (area) {
      // The page can't take the window back with it any more.
      if (tab.fullScreen) area.window.setFullScreen(false)
      area.active = null
      attach(area)
      publish(area)
    }
    tabs.delete(tab.id)
    for (const page of [tab.page, ...tab.kept]) closePage(tab, page)
  }

  const ensureActive = (area: Area): Tab => {
    // An address asked for over a guest opens beside it: a guest never shows a web page.
    if (area.active && !area.active.guest) return area.active
    const tab = createTab()
    show(area, tab)
    return tab
  }

  const reload = (tab: Tab) => {
    const { page } = tab
    start(page, () => {
      page.pending = 'reload'
      page.contents.reload()
    })
  }
  const goToIndex = (tab: Tab, index: number) => {
    const from = tab.page
    const { documents } = from
    const inPlace =
      !worthKeeping(tab) ||
      index === from.index ||
      (documents[index] !== undefined && documents[index] === documents[from.index])
    if (inPlace) {
      return start(from, () => {
        from.pending = 'back_forward'
        from.contents.navigationHistory.goToIndex(index)
      })
    }
    // With the same session history, so the page has its scroll position and form fields again.
    const entries = from.contents.navigationHistory.getAllEntries()
    const page = addPage(tab)
    let again = false
    start(page, () => {
      page.pending = 'back_forward'
      if (again) return load(tab, entries[index]!.url)
      again = true
      page.contents.navigationHistory.restore({ entries, index }).catch((error: unknown) => {
        console.warn('Could not open the page again', error)
      })
    })
  }

  /** What the address bar, the keys and the mouse do to the page an area shows. */
  const controlsOf = (area: Area) => {
    const onActive = (action: (tab: Tab) => void) => () => {
      const tab = area.active
      if (!live(tab)) return
      if (area === main) emit({ tabId: tab.id, type: 'requested' })
      if (tab.guest) return
      action(tab)
    }
    return {
      back: onActive((tab) => {
        // The failed page isn't in the stack's tree: back is the page it was opened from.
        if (failedOver(tab)) return tab.before ? giveUp(tab) : goToIndex(tab, tab.page.index)
        if (resolver?.back(tab.id)) return
        start(tab.page, () => {
          tab.page.pending = 'back_forward'
          tab.contents.navigationHistory.goBack()
        })
      }),
      forward: onActive((tab) => {
        if (resolver?.forward(tab.id)) return
        start(tab.page, () => {
          tab.page.pending = 'back_forward'
          tab.contents.navigationHistory.goForward()
        })
      }),
      reload() {
        area.active?.guest?.reload()
        onActive(reload)()
      },
      stop: onActive((tab) => {
        arrived(tab.page)
        tab.contents.stop()
      }),
      retry: onActive((tab) => {
        tab.refocus = true
        if (tab.problem?.kind === 'unresponsive') endPage(tab.page, () => reload(tab))
        else reload(tab)
      }),
      zoom(step: ZoomStep) {
        const tab = area.active
        if (!live(tab)) return
        tab.contents.setZoomFactor(nextZoomFactor(tab.contents.getZoomFactor(), step))
        publishZoom()
      },
      state: () => state(area),
    }
  }
  /** The same and more, for the other features' main code. */
  const pageControlsOf = (area: Area): PageControls => ({
    ...controlsOf(area),
    load: (input) => open(ensureActive(area), input, 'assistant'),
    waitForLoad(timeoutMs) {
      const tab = area.active
      if (!live(tab) || !tab.contents.isLoading()) return Promise.resolve(null)
      const contents = tab.contents
      return new Promise((resolve) => {
        let failure: string | null = null
        const failed = (
          _event: unknown,
          code: number,
          description: string,
          _url: string,
          isMainFrame: boolean,
        ) => {
          // -3 is a load another navigation replaced or the user stopped, not an error.
          if (isMainFrame && code !== -3) failure = description || `error ${code}`
        }
        const done = () => {
          clearTimeout(timer)
          contents.off('did-stop-loading', done)
          contents.off('did-fail-load', failed)
          resolve(failure)
        }
        const timer = setTimeout(done, timeoutMs)
        contents.on('did-stop-loading', done)
        contents.on('did-fail-load', failed)
      })
    },
    setHidden(hidden, by) {
      publishCover(area, () => {
        if (hidden) area.hiddenBy.add(by)
        else area.hiddenBy.delete(by)
      })
      area.attached?.view.setVisible(inView(area))
    },
    contents: () => (live(area.active) && !area.active.guest ? area.active.contents : null),
  })
  /** Connects an area with its window and its chrome UI. */
  const serve = (area: Area) => {
    const page = controlsOf(area)
    area.window.on('resize', () => layout(area))
    // By the window's own command (F11), which the page isn't told of.
    area.window.on('leave-full-screen', () => leaveFullScreen(area.active))
    area.window.on('focus', () => {
      if (attended === area || !areas.has(area)) return
      attended = area
      emitAttended()
    })
    // Mouse back/forward buttons (Windows reports them as app commands).
    area.window.on('app-command', (_event, command: string) => {
      if (command === 'browser-backward') page.back()
      else if (command === 'browser-forward') page.forward()
    })
    area.ipc.handle(channels.go, (input) => {
      const url = typeof input === 'string' ? toUrl(input) : null
      if (url === null) throw new TypeError(`${channels.go} expects an http(s) URL`)
      const tab = ensureActive(area)
      open(tab, url, 'typed')
      tab.refocus = true
      inSight(tab).contents.focus()
    })
    area.ipc.handle(channels.back, () => page.back())
    area.ipc.handle(channels.forward, () => page.forward())
    area.ipc.handle(channels.reload, () => page.reload())
    area.ipc.handle(channels.stop, () => page.stop())
    area.ipc.handle(channels.zoom, (step) => page.zoom(parseZoomStep(step)))
    area.ipc.handle(channels.retry, () => page.retry())
    area.ipc.handle(channels.wait, () => {
      if (area.active?.problem?.kind === 'unresponsive') setProblem(area.active, null)
    })
    // What hid the page (an overlay of the chrome UI) went with the chrome UI.
    area.window.webContents.on('render-process-gone', () => {
      publishCover(area, () => area.hiddenBy.clear())
      area.attached?.view.setVisible(inView(area))
    })
    area.ipc.handle(channels.state, page.state)
    area.ipc.handle(channels.setInsets, (value) => {
      const insets = parseInsets(value)
      // The chrome UI made room for something of its own (the find bar, say), not for a window of
      // another size: a page that fills the screen would lie over it.
      const size = String(area.window.getContentSize())
      if (size === area.insetsFor && !sameInsets(insets, area.insets)) leaveFullScreen(area.active)
      area.insetsFor = size
      publishCover(area, () => (area.insets = insets))
      layout(area)
    })
    const view: PageAreaView = {
      window: area.window,
      ipc: area.ipc,
      main: area === main,
      page: pageControlsOf(area),
      tabId: () => area.active?.id ?? null,
      contents: () => view.page.contents(),
      guest: () => (live(area.active) && area.active.guest ? area.active.contents : null),
      inView() {
        const { width, height } = bounds(area)
        return inView(area) && width > 0 && height > 0
      },
      onPageChanged: (listener) => void area.pageListeners.add(listener),
    }
    area.view = view
    pageAreas.add(view)
    areaListeners.forEach((listener) => listener(view))
  }

  serve(main)
  controls = main.view!.page

  tabControls = {
    active: () => main.active?.id ?? null,
    attended() {
      const tab = attended.active
      return {
        tabId: tab?.id ?? null,
        contents: live(tab) && !tab.guest ? tab.contents : null,
        window: attended.window,
      }
    },
    addWindow(areaWindow, areaIpc) {
      const area = newArea(areaWindow, areaIpc)
      areas.add(area)
      serve(area)
      return {
        page: area.view!.page,
        show(id) {
          const tab = tabs.get(id)
          if (tab) show(area, tab)
        },
        release() {
          show(area, null)
          areas.delete(area)
          if (area.view) pageAreas.delete(area.view)
          if (attended !== area) return
          attended = main
          emitAttended()
        },
      }
    },
    idOf: (contents) => [...tabs.values()].find((tab) => tab.contents === contents)?.id ?? null,
    ids: () => [...tabs.keys()],
    create({ url, activate: shown, transition = 'typed' }) {
      const tab = createTab()
      if (url !== undefined) open(tab, url, transition)
      if (shown) activate(tab)
      return tab.id
    },
    createGuest: (guest) => createGuest(guest).id,
    endGuest(contents) {
      const tab = [...tabs.values()].find((candidate) => candidate.contents === contents)
      if (!tab?.guest) return
      tab.guest.gone = true
      const area = areaOf(tab)
      if (!area) return
      if (contents.isFocused()) area.window.webContents.focus()
      area.attached?.view.setVisible(false)
      publish(area)
    },
    activate: (id) => {
      if (id === null) activate(null)
      else {
        const tab = tabs.get(id)
        if (tab) activate(tab)
      }
    },
    close: (id) => {
      const tab = tabs.get(id)
      if (tab) closeTab(tab)
    },
    load(id, url, transition) {
      const tab = tabs.get(id)
      return tab !== undefined && !tab.guest && open(tab, url, transition) !== null
    },
    entries(id) {
      const tab = tabs.get(id)
      if (!live(tab ?? null)) return tab ? { urls: [], index: -1 } : null
      const history = tab!.contents.navigationHistory
      return { urls: history.getAllEntries().map((e) => e.url), index: history.getActiveIndex() }
    },
    goToIndex(id, index) {
      const tab = tabs.get(id)
      if (!live(tab ?? null)) return
      goToIndex(tab!, index)
    },
    name(id, name) {
      const tab = tabs.get(id)
      if (!tab) return
      tab.page.name = name
      for (const page of tab.kept) {
        if (page.name === name && page !== tab.before) closeKept(tab, page)
      }
    },
    showKept(id, name) {
      const tab = tabs.get(id)
      if (!tab) return false
      // The one shown, unless it failed to load or crashed.
      if (tab.page.name === name && tab.page.arrived) return tab.problem === null
      const page = tab.kept.find((other) => other.name === name && !other.contents.isCrashed())
      if (page) showKept(tab, page)
      return page !== undefined
    },
    keepOnly(id, wanted) {
      const tab = tabs.get(id)
      for (const page of tab?.kept ?? []) {
        if (page !== tab!.before && (page.name === null || !wanted(page.name))) {
          closeKept(tab!, page)
        }
      }
    },
    prepare(input) {
      const url = toUrl(input)
      if (url === null) return null
      const tab = createTab()
      tab.held = []
      tab.view.setBounds(bounds(main))
      open(tab, url, 'typed')
      return tab.id
    },
    prepared(id) {
      const tab = tabs.get(id)
      return tab?.held ? tab.preparedState : null
    },
    focus(id) {
      const tab = tabs.get(id)
      if (!tab || tab.contents.isDestroyed()) return
      // The page on its way gets it from the one in view.
      if (tab.before) tab.refocus = true
      inSight(tab).contents.focus()
    },
    audio(id) {
      const tab = tabs.get(id)
      if (!tab) return null
      const heard = audibleIn(tab)
      const { muted } = tab
      if (!heard) return { audible: false, muted }
      const elsewhere = heard !== tab.page && heard.name !== null
      return { audible: true, muted, ...(elsewhere && { kept: heard.name! }) }
    },
    setMuted(id, muted) {
      const tab = tabs.get(id)
      if (!tab || tab.contents.isDestroyed() || tab.muted === muted) return
      tab.muted = muted
      for (const { contents } of [tab.page, ...tab.kept]) {
        if (!contents.isDestroyed()) contents.setAudioMuted(muted)
      }
      emit({ tabId: id, type: 'audio', audible: audibleIn(tab) !== undefined, muted })
    },
  }
}
