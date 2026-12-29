export const channels = {
  suggest: 'history:suggest',
  search: 'history:search',
  screenshot: 'history:screenshot',
  current: 'history:current',
  setNote: 'history:set-note',
  delete: 'history:delete',
  clear: 'history:clear',
  settings: 'history:settings',
  updateSettings: 'history:update-settings',
  requestOpen: 'history:request-open',
  recall: 'history:recall',
  cancelRecall: 'history:cancel-recall',
  requestRecall: 'history:request-recall',
  map: 'history:map',
  requestMap: 'history:request-map',
  // Main → UI.
  open: 'history:open',
  openRecall: 'history:open-recall',
  openMap: 'history:open-map',
  recallShown: 'history:recall-shown',
  changed: 'history:pages-changed',
  settingsChanged: 'history:settings-changed',
} as const

/** A visit lasting this long (active time) makes a page worth a screenshot and a summary. */
export const HIGH_DWELL_MS = 30_000
export const MAX_NOTE = 4000
export const MAX_QUERY = 500
/** Longest sketch, as a `data:image/jpeg;base64,` URL. */
export const MAX_SKETCH = 1_000_000

export interface SearchRequest {
  /** '' lists the most recent pages. */
  query: string
  /**
   * Also ask the selected model for pages related by meaning and merge them in (sends candidate
   * pages' titles, addresses, summaries and notes to it). Without it nothing leaves the computer.
   */
  related: boolean
  /** Only pages with a note. */
  bookmarked: boolean
}

/** A page in history, as the UI sees it (no visible text, no screenshot bytes). */
export interface HistoryPage {
  id: number
  url: string
  title: string
  description: string | null
  /** Epoch milliseconds. */
  lastVisitAt: number
  visitCount: number
  /** Total active time on the page, milliseconds. */
  dwellMs: number
  note: string | null
  summary: string | null
  /** There is a picture of the page: a screenshot or at least a thumbnail. */
  hasScreenshot: boolean
  /** Excerpt around the match, matched words wrapped in SNIPPET_START / SNIPPET_END. */
  snippet?: string
}

export const SNIPPET_START = '\u0002'
export const SNIPPET_END = '\u0003'

export interface SearchResult {
  pages: HistoryPage[]
  /** Why the results aren't what was asked for (e.g. related pages could not be looked up). */
  notice?: string
}

/** A visited page for the prompt's URL suggestions. */
export interface VisitedSuggestion {
  url: string
  title: string
}

export interface HistorySettings {
  /** Summarise pages with high dwell time with the selected model (sends page content to it). */
  summaries: boolean
  /**
   * Have the selected model name the topics of every visited page, for the search over all stacks
   * (sends its title, description and the start of its text).
   */
  topics: boolean
}

export interface OpenRequest {
  query?: string
  /** Show the note editor for the current page. */
  note?: boolean
}

/** How Recall shows its result. */
export type RecallView = 'words' | 'images'

export interface RecallRequest {
  /** What to recall, in the user's words; may be '' when there's a sketch. */
  query: string
  /** A drawing of a picture on the wanted pages, as a `data:image/jpeg;base64,` URL. */
  sketch: string | null
}

/** A recalled page: how well it matches (0–1) and what it is about. */
export interface RecalledPage extends HistoryPage {
  score: number
  keywords: string[]
}

/** A word of the keyword cloud: the summed score of the pages that carry it. */
export interface RecallKeyword {
  text: string
  weight: number
  pageIds: number[]
}

export interface RecallResult {
  /** The view the model suggests for the request. */
  view: RecallView
  /** Best match first. */
  pages: RecalledPage[]
  /** Heaviest first. */
  keywords: RecallKeyword[]
  /** Why the result isn't what was asked for (fallback to text matches, an error). */
  notice?: string
}

/** A recall the assistant ran (recall_history), for the Recall page to show. */
export interface RecallShown {
  query: string
  result: RecallResult
  view: RecallView
  /** The assistant looked for a picture the user attached. */
  byImage: boolean
}

/** How far back the history map reaches. */
export const MAP_RANGES = ['24h', '7d', '30d', 'all'] as const
export type MapRange = (typeof MAP_RANGES)[number]
/** Most pages on the map; the most recently visited ones win. */
export const MAP_LIMIT = 300
export const MAX_MAP_TEXT = 200

export interface MapRequest {
  range: MapRange
  /** Narrows the pages by title, address or keywords; '' keeps all. */
  text: string
}

/** A page on the map. */
export interface MapNode {
  id: number
  url: string
  title: string
  domain: string
  visitCount: number
  lastVisitAt: number
  keywords: string[]
  /** The group the page belongs to; null for pages that relate to no other page. */
  group: number | null
}

/** `link`: `from` led to `to`, directed; `keyword`: the pages share keywords, undirected. */
export interface MapEdge {
  from: number
  to: number
  kind: 'link' | 'keyword'
  weight: number
}

export interface MapGroup {
  id: number
  label: string
  pageIds: number[]
}

export interface MapResult {
  nodes: MapNode[]
  edges: MapEdge[]
  groups: MapGroup[]
  /** Pages matching the request, before the limit. */
  total: number
}

export interface HistoryApi {
  /** Visited pages whose URL (without scheme and www.) or domain starts with `text`. */
  suggest(text: string): Promise<VisitedSuggestion[]>
  search(request: SearchRequest): Promise<SearchResult>
  /** The page's picture (its screenshot, or else its thumbnail) as a `data:image/jpeg` URL, or null. */
  screenshot(id: number): Promise<string | null>
  /** The page shown in the page view, if history recorded it. */
  current(): Promise<HistoryPage | null>
  /** Sets (or with null / '' removes) the note of a page; a page with a note is a bookmark. */
  setNote(id: number, note: string | null): Promise<void>
  delete(id: number): Promise<void>
  /** Removes history; noted pages keep their URL, title and note unless `all`. */
  clear(all: boolean): Promise<void>
  settings(): Promise<HistorySettings>
  updateSettings(update: Partial<HistorySettings>): Promise<HistorySettings>
  /** Opens the history view (from a /command); main answers with an `open` event. */
  requestOpen(request: OpenRequest): Promise<void>
  onOpen(listener: (request: OpenRequest) => void): () => void
  /** Pages matching a request and/or a sketch, chosen by the selected model, for the cloud. */
  recall(request: RecallRequest): Promise<RecallResult>
  /** Stops a recall in flight (its answer is then empty). */
  cancelRecall(): Promise<void>
  /** Opens the Recall page with `query` (from /recall); main answers with an `openRecall` event. */
  requestRecall(query: string): Promise<void>
  onOpenRecall(listener: (query: string) => void): () => void
  /** The map of visited pages: groups, link-follows and shared keywords. */
  map(request: MapRequest): Promise<MapResult>
  /** Opens the History map page (from /history-map); main answers with an `openMap` event. */
  requestMap(): Promise<void>
  onOpenMap(listener: () => void): () => void
  /** The assistant recalled pages (recall_history); the Recall page opens with them. */
  onRecallShown(listener: (shown: RecallShown) => void): () => void
  /** History changed in a way an open view should show (note, delete, clear). */
  onChanged(listener: () => void): () => void
  onSettingsChanged(listener: (settings: HistorySettings) => void): () => void
}
