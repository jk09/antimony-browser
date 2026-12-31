import type { OverlayBox } from '../../shared/overlay'

export const channels = {
  state: 'stacks:state',
  goToNode: 'stacks:go-to-node',
  switch: 'stacks:switch',
  create: 'stacks:create',
  openAddress: 'stacks:open-address',
  close: 'stacks:close',
  outline: 'stacks:outline',
  closeNode: 'stacks:close-node',
  closeBranch: 'stacks:close-branch',
  undoClose: 'stacks:undo-close',
  home: 'stacks:home',
  setHome: 'stacks:set-home',
  setMuted: 'stacks:set-muted',
  muteAll: 'stacks:mute-all',
  sound: 'stacks:sound',
  soundChanged: 'stacks:sound-changed',
  setBreadcrumbs: 'stacks:set-breadcrumbs',
  placeSearch: 'stacks:place-search',
  placeEditor: 'stacks:place-editor',
  openWindow: 'stacks:open-window',
  toMainWindow: 'stacks:to-main-window',
  pages: 'stacks:pages',
  openPage: 'stacks:open-page',
  searchIndex: 'stacks:search-index',
  coverForOverview: 'stacks:cover-for-overview',
  overviewShown: 'stacks:overview-shown',
  move: 'stacks:move',
  rename: 'stacks:rename',
  history: 'stacks:history',
  historyPages: 'stacks:history-pages',
  historyPicture: 'stacks:history-picture',
  historyCovers: 'stacks:history-covers',
  summarizeHistory: 'stacks:summarize-history',
  restore: 'stacks:restore',
  restorePage: 'stacks:restore-page',
  openVisited: 'stacks:open-visited',
  deleteRecord: 'stacks:delete-record',
  requestHistory: 'stacks:request-history',
  setLook: 'stacks:set-look',
  createFolder: 'stacks:create-folder',
  renameFolder: 'stacks:rename-folder',
  removeFolder: 'stacks:remove-folder',
  moveToFolder: 'stacks:move-to-folder',
  openFolder: 'stacks:open-folder',
  setFolderView: 'stacks:set-folder-view',
  stateChanged: 'stacks:state-changed',
  openHistory: 'stacks:open-history',
  system: 'stacks:system',
  openSystemPage: 'stacks:open-system-page',
  closeSystemPage: 'stacks:close-system-page',
  systemChanged: 'stacks:system-changed',
  // A shortcut or File menu item (main → UI), not a state change; the UI runs it like its button.
  command: 'stacks:command',
} as const

/**
 * What Ctrl/Cmd+R, +T, +W, +Alt+W, +E, +B and +Shift+F (and their File menu items) ask the UI to do, and the
 * item that gives the current stack a window of its own. Alt+← and Alt+→ (Cmd+[ and Cmd+] on macOS)
 * open the page before or after the current one. The
 * overview of all stacks: open it, with Ctrl+[Shift+]Tab open it or step through it, or close it
 * (main already shows the page again).
 */
export type StackCommand =
  | 'reload'
  | 'new'
  // Main opens the window itself.
  | 'new-window'
  | 'close-page'
  | 'close-branch'
  | 'focus-tree'
  | 'search'
  | 'toggle-panel'
  | 'open-window'
  | 'page-back'
  | 'page-forward'
  | 'overview'
  | 'overview-next'
  | 'overview-previous'
  | 'overview-close'

/** The name the chrome UI opens the search popup's own view with (`window.open`). */
export const SEARCH_POPUP = 'stack-search'
/** The same for the popup that edits the tab's name, colour and icon. */
export const EDITOR_POPUP = 'stack-editor'

/** The colours a stack can have; the values are the `--stack-*` tokens of the theme. */
export const stackColors = [
  'blue',
  'orange',
  'green',
  'purple',
  'red',
  'teal',
  'gold',
  'pink',
] as const
export type StackColor = (typeof stackColors)[number]

/** The icons a stack can have, drawn by `ui/StackBadge.tsx`. */
export const stackIcons = [
  'star',
  'leaf',
  'book',
  'cup',
  'globe',
  'bolt',
  'moon',
  'flag',
  'music',
  'flask',
  'cloud',
  'key',
  'chart',
  'heart',
  'camera',
  'pin',
  'sun',
  'code',
  'anchor',
  'chat',
  'drop',
  'case',
  'bell',
  'cart',
] as const
export type StackIconName = (typeof stackIcons)[number]

/** The id and name of the stack that holds the browser's own pages. */
export const SYSTEM_STACK = 'system'

/** The browser's own pages, drawn by the chrome UI in the page area. */
export const systemPageIds = [
  'history',
  'stack-history',
  'recall',
  'map',
  'skills',
  'passwords',
  'appearance',
  'welcome',
] as const
export type SystemPageId = (typeof systemPageIds)[number]

/** Which of the browser's own pages are open, and which one is shown instead of a web page. */
export interface SystemState {
  open: SystemPageId[]
  shown: SystemPageId | null
  /** Counts the times a page was asked for: the shown one takes the keyboard each time. */
  asked: number
}

/** A folder of stacks and other folders; stored in `stacks.json`. */
export interface StackFolder {
  id: string
  /** As typed, unique in its folder. */
  name: string
  /** The folder it is in; null at the top level. */
  parentId: string | null
}

/** One page in a stack's tree. */
export interface StackNode {
  id: number
  url: string
  title: string
  parentId: number | null
  /** In creation order. */
  children: number[]
  /** Epoch milliseconds the node was last the active one. */
  lastVisitedAt: number
}

/** A site's icon and the host it belongs to, so that it isn't shown for another one. */
export interface SiteIcon {
  host: string
  /** A small PNG as a `data:` URL. */
  image: string
}

/** What a stack's badge shows: the chosen icon, else the site's, else the site's letter. */
export interface StackLook {
  color: StackColor
  icon?: StackIconName
  siteIcon?: string
  /** '' before the first page. */
  letter: string
}

/** A tab's navigation as a tree; stored in `stacks.json`. */
export interface Stack {
  id: string
  /** Derived once from the first page that isn't a search; null until then ("New tab"). */
  name: string | null
  /** The name is only what was searched for, until the search leads to a page. */
  searchName?: boolean
  nodes: Record<number, StackNode>
  rootId: number | null
  activeId: number | null
  nextNodeId: number
  lastUsedAt: number
  /** The root was opened as the home page: the stack is named after a page opened from it. */
  startRoot?: boolean
  /** Created by an import at this time (epoch milliseconds). */
  imported?: number
  /** Set by `giveLook` for every open stack; missing only in what is read from older files. */
  color?: StackColor
  /** The icon the user chose instead of the site's. (Files have an `icon` that nobody chose.) */
  ownIcon?: StackIconName
  /** The icon of the page the stack is named after. */
  siteIcon?: SiteIcon
  /** The folder it is in; missing at the top level. */
  folderId?: string
  /** It shows the result of a script instead of pages. Stored only if `saved` can make it again. */
  script?: { title: string; saved?: SavedRun }
}

/** A script saved as /name and the arguments it ran with, by parameter. */
export interface SavedRun {
  name: string
  params: Record<string, string>
}

/** The only row of a tab that shows the result of a script. */
export const SCRIPT_NODE = 1

/** A page read from another browser's export. */
export interface ImportedPage {
  url: string
  title: string
  /** Epoch milliseconds of its first visit. */
  at: number
}

/** Related pages from an import that make one stack (at least two to be made). */
export interface ImportedStack {
  /** What to name the stack; derived from its first page when empty. */
  name: string
  /** Epoch milliseconds of the latest visit to any of its pages. */
  lastAt: number
  /** Oldest first: the order of the stack's chain. */
  pages: ImportedPage[]
}

/** What `importStacks` (exported from `main.ts`) did. */
export interface ImportedStacks {
  created: number
  /** Groups left out: too short, already imported, or no room (50 stacks at most). */
  skipped: number
}

/** The home page until `/home` changes or clears it. */
export const DEFAULT_HOME = 'https://www.bing.com/'

/** A row of the tree as the header shows it, in depth-first order. */
export interface StackRow {
  id: number
  url: string
  title: string
  depth: number
  /** The last child of its parent (└ instead of ├). */
  last: boolean
}

/** A stack's tab muted, playing sound (not muted), or neither (also without a live tab). */
export type StackAudio = 'playing' | 'muted' | null

/** The page a live tab shows, for the ribbon's list of pages to mute. */
export interface PageSound {
  stackId: string
  /** The tab's name; '' without one yet. */
  name: string
  /** The page's title, else its address. */
  title: string
  /** It plays sound, also while muted; may lag a couple of seconds behind silence. */
  audible: boolean
  muted: boolean
}

export interface StackSummary extends StackLook {
  id: string
  /** '' for a stack without a name yet. */
  name: string
  rootTitle: string
  pages: number
  audio: StackAudio
  /** The stack of the browser's own pages: it can't be renamed, recoloured or moved. */
  system?: true
  /** It shows the result of a script, only in the browser window. */
  script?: true
  /** The stack is in a window of its own. */
  ownWindow?: true
  /** The folder it is in; missing at the top level. */
  folderId?: string
}

/** A row with the reference `@<stack>/<ref>` that names the page in the prompt. */
export interface StackPageRow extends StackRow {
  /** Slug of the title (else the host), unique within the stack. */
  ref: string
}

/** A named stack with all its pages, for the prompt's `@` suggestions. */
export interface StackPages {
  id: string
  name: string
  rootTitle: string
  /** All pages in depth-first order. */
  rows: StackPageRow[]
  /** The stack's active page. */
  activeId: number | null
}

/** A page as the overview searches it. */
export interface IndexedPage {
  id: number
  url: string
  title: string
  /** What it is about (history's `pageTopics`), prepared when it was visited; '' if unknown. */
  topics: string
}

/** An open stack with everything the overview's search looks at. */
export interface IndexedStack {
  id: string
  /** In tree order. */
  pages: IndexedPage[]
}

/** Longest search in the stack history. */
export const MAX_STACK_QUERY = 500
/** Most stacks one request for summaries covers. */
export const MAX_SUMMARIZED_STACKS = 60

/** A stack in the stack history: open, or closed and restorable. */
export interface RecordedStack extends Omit<StackLook, 'color'> {
  id: string
  /** '' for a stack closed before it got a name. */
  name: string
  /** Title (else address) of its first page. */
  title: string
  /** All pages ever open in it. */
  pages: number
  color?: StackColor
  lastUsedAt: number
  /** Epoch milliseconds; null while the stack is open. */
  closedAt: number | null
  /** The search matched its name (always without a search), not only some of its pages. */
  named: boolean
  /** What it was about: written by a model on request, else the titles of its first pages. */
  summary: string
  /** A model wrote `summary`, and the stack has as many pages as then. */
  summarized: boolean
}

/** One of the few pages that stand for a recorded stack. */
export interface StackCover {
  id: number
  url: string
  /** A `data:image/jpeg` URL, or null when history has no picture of the page. */
  picture: string | null
}

/** A page of a recorded stack. */
export interface RecordedPage {
  id: number
  url: string
  title: string
  /** Epoch milliseconds. */
  openedAt: number
  lastVisitedAt: number
  /** Closed while its stack was open. */
  closed: boolean
}

/** A page the user closed together with the pages opened from it; `undoClose` brings all back. */
export interface ClosedBranch {
  /** Different for every close. */
  id: number
  /** The closed page's title, else its address. */
  title: string
  /** How many pages under it closed with it (at least one). */
  children: number
}

export interface StacksState {
  /** The current stack; null with no stack at all ("New tab"). */
  current: { id: string; name: string; rows: StackRow[]; activeId: number | null } | null
  /** All stacks in the user's order (new ones on top; the assistant's move_tab changes it). */
  stacks: StackSummary[]
  /** The stack ids, most recently used first (Ctrl+Tab in the overview). */
  recent: string[]
  /** The last close, while it can be undone and took more than one page. */
  closed?: ClosedBranch
  /** The pages are shown as breadcrumbs over the page, in every window, not as a list beside it. */
  breadcrumbs?: true
  /** Every folder, in no order; missing without any, and in a stack's own window. */
  folders?: StackFolder[]
  /** The overview shows the stacks by folder, not all at once. */
  folderView?: true
}

/**
 * The window of a single stack has part of this: `state` and the events tell of its stack only, and
 * main answers `openAddress`, `goToNode`, `closeNode`, `closeBranch`, `undoClose`, `home`, `setMuted`, `muteAll`, `sound`, `setBreadcrumbs`, `placeSearch`, `placeEditor` and `toMainWindow` there, and
 * `rename` and `setLook` for its own stack.
 */
export interface StacksApi {
  state(): Promise<StacksState>
  /** Loads a node of the current stack; the tree doesn't change. */
  goToNode(nodeId: number): Promise<void>
  /**
   * Makes a stack current (its tab is created if it isn't live); one in a window of its own stays
   * there, and that window comes to the front.
   */
  switch(stackId: string): Promise<void>
  /**
   * Starts a stack in a new tab at the home page (empty without one) and makes it current; in a
   * folder if given.
   */
  create(folderId?: string): Promise<void>
  /**
   * Opens an address typed in the window's prompt (an http(s) URL) in a new stack shown there, or in
   * the stack shown while that has no page but the home page; focuses the page.
   */
  openAddress(url: string): Promise<void>
  close(stackId: string): Promise<void>
  /** Moves a stack with at least one page to a window of its own; the current one gives way to the next. */
  openWindow(stackId: string): Promise<void>
  /** From a stack's own window: closes it and shows the stack in the browser window. */
  toMainWindow(): Promise<void>
  /**
   * Removes one node of the current stack; the pages opened from it move up. The last one closes
   * the stack.
   */
  closeNode(nodeId: number): Promise<void>
  /** Removes a node of the current stack and every node under it. The root closes the stack. */
  closeBranch(nodeId: number): Promise<void>
  /** Brings back the pages of `StacksState.closed` (by its id), and shows the page shown before. */
  undoClose(closedId: number): Promise<void>
  /** The URL new stacks open at, or null for an empty stack. */
  home(): Promise<string | null>
  /** Sets (an http(s) URL) or clears (null) the home page. */
  setHome(url: string | null): Promise<void>
  /** Mutes or unmutes the stack's tab; a stack without a live tab is ignored. */
  setMuted(stackId: string, muted: boolean): Promise<void>
  /** Mutes or unmutes the page of every live tab, in all windows; tabs opened later aren't. */
  muteAll(muted: boolean): Promise<void>
  /** The pages of all live tabs, in the user's order of tabs. The same in every window. */
  sound(): Promise<PageSound[]>
  onSoundChanged(listener: (pages: PageSound[]) => void): () => void
  /** Shows the pages as breadcrumbs over the page, or as a list beside it; kept after a restart. */
  setBreadcrumbs(breadcrumbs: boolean): Promise<void>
  /** Shows the search popup's view (the window opened as `SEARCH_POPUP`) there, over the page. */
  placeSearch(box: OverlayBox): Promise<void>
  /** The same for the view of the popup that edits the tab (`EDITOR_POPUP`). */
  placeEditor(box: OverlayBox): Promise<void>
  /**
   * The stack's outline as text for the model, or, for `name/ref`, that page; null if no stack
   * (or page) has that name.
   */
  outline(name: string): Promise<string | null>
  /** Every named stack with all its pages, most recently used first. */
  pages(): Promise<StackPages[]>
  /** Makes a stack current (if it isn't) and loads one of its pages; focuses the page. */
  openPage(stackId: string, nodeId: number): Promise<void>
  /** Every open stack's pages with what they are about, for the overview's search. */
  searchIndex(): Promise<IndexedStack[]>
  /**
   * The overview is about to open: a picture of the page (a JPEG data URL) to show through it, or
   * null without a page in sight. The page itself stays visible until `overviewShown(true)`.
   */
  coverForOverview(): Promise<string | null>
  /**
   * The overview opened or closed: it covers the window, so the page view is hidden meanwhile.
   * `true` is ignored if main has closed the overview since `coverForOverview`.
   */
  overviewShown(shown: boolean): Promise<void>
  /** Moves a stack to `index` of the order (0 = top; past the end = last). */
  move(stackId: string, index: number): Promise<void>
  /** Makes a folder (`name` gets a number if it's taken there) and resolves with its id. */
  createFolder(name: string, parentId: string | null): Promise<string>
  /** Renames a folder; a name without anything to show changes nothing. */
  renameFolder(folderId: string, name: string): Promise<void>
  /** Removes a folder; what is in it moves to the folder it was in. Nothing closes. */
  removeFolder(folderId: string): Promise<void>
  /** Puts stacks and folders into a folder, or at the top level (null). */
  moveToFolder(
    items: { stackIds: string[]; folderIds: string[] },
    folderId: string | null,
  ): Promise<void>
  /**
   * Shows each stack of a folder that has no folders inside in a window of its own, side by side on
   * the browser window's screen: as many as fit there, the first in the user's order.
   */
  openFolder(folderId: string): Promise<void>
  /** Shows the overview by folder, or flat; kept after a restart. */
  setFolderView(folderView: boolean): Promise<void>
  /**
   * Renames a stack: `name` is slugged and made unique (-2, -3…); one without letters or digits
   * changes nothing. Resolves with the name the stack has now.
   */
  rename(stackId: string, name: string): Promise<string>
  /**
   * All stacks ever open, last used first; with a query those whose name, or one of whose pages,
   * has every word.
   */
  history(query: string): Promise<RecordedStack[]>
  /** Every page ever open in a recorded stack, in the order they were opened. */
  historyPages(stackId: string): Promise<RecordedPage[]>
  /** History's picture of a recorded page as a `data:image/jpeg` URL, or null. */
  historyPicture(stackId: string, pageId: number): Promise<string | null>
  /** Up to four pages that stand for a recorded stack: last visited first, with pictures first. */
  historyCovers(stackId: string): Promise<StackCover[]>
  /**
   * Has the selected model write the summaries of these recorded stacks (at most
   * `MAX_SUMMARIZED_STACKS`), from their names and their pages' titles and sites. `onChanged`
   * tells as they arrive. Rejects when the model can't be asked, or is still busy with a request.
   */
  summarizeHistory(stackIds: string[]): Promise<void>
  /** Reopens a closed stack with all its recorded pages and makes it current. */
  restore(stackId: string): Promise<void>
  /** Opens a recorded page in its stack, restoring the stack or the page if it was closed. */
  restorePage(stackId: string, pageId: number): Promise<void>
  /**
   * Opens a page of the browsing history in the stack that contains it, restoring the stack or the
   * page if it was closed: a stack that still has the page open, else the one where it was visited
   * last. False (nothing opened) when no recorded stack has it.
   */
  openVisited(url: string): Promise<boolean>
  /** Deletes a closed stack from the stack history; browsing history keeps its pages. */
  deleteRecord(stackId: string): Promise<void>
  /** Opens the stack history (/history-tabs); main answers with an `openHistory` event. */
  requestHistory(query: string): Promise<void>
  onOpenHistory(listener: (query: string) => void): () => void
  /** The browser's own pages now, for UI that starts after they were opened. */
  system(): Promise<SystemState>
  /** Opens one of the browser's own pages (or goes back to it) in the System stack and shows it. */
  openSystemPage(page: SystemPageId): Promise<void>
  /** Closes one; after the last one the web page shows again. */
  closeSystemPage(page: SystemPageId): Promise<void>
  onSystemChanged(listener: (state: SystemState) => void): () => void
  /** Sets a stack's colour and icon; null for the icon of its site. */
  setLook(stackId: string, look: { color: StackColor; icon: StackIconName | null }): Promise<void>
  /** Called whenever stacks or the current tree change. Returns an unsubscribe function. */
  onChanged(listener: (state: StacksState) => void): () => void
  /** Called when a stack shortcut is pressed. Returns an unsubscribe function. */
  onCommand(listener: (command: StackCommand) => void): () => void
}
