import { join } from 'node:path'
import { app, nativeImage, powerMonitor } from 'electron'
import type { MainContext } from '../../app/main/features'
import { translationIn } from '../../shared/translated-url'
import { openOrSetAside } from '../../app/main/damaged-files'
import { createJsonStore } from '../../app/main/json-store'
import { browserLanguage } from '../../app/main/language'
import {
  complete,
  provideBookmarks,
  provideHistorySearch,
  providePageText,
  type AttachedImage,
  type HistoryHit,
  type HistoryRecall,
} from '../agent/main'
import { focusedPageArea, getTabs, onPageArea, onPageEvent } from '../navigation/main'
import { filledPassword } from '../passwords/main'
import {
  channels,
  MAX_NOTE,
  MAP_LIMIT,
  MAP_RANGES,
  MAX_MAP_TEXT,
  MAX_QUERY,
  type MapRange,
  type MapRequest,
  type MapResult,
  MAX_SKETCH,
  type HistorySettings,
  type OpenRequest,
  type RecalledPage,
  type RecallRequest,
  type RecallResult,
  type RecallShown,
  type SearchRequest,
  type SearchResult,
  SNIPPET_END,
  SNIPPET_START,
  type HistoryPage,
} from './ipc'
import { HistoryDb, type BookmarkRow, type VisitRow } from './main/db'
import { buildMap } from './main/map'
import {
  aggregateKeywords,
  MAX_SCREENSHOTS,
  parseRecall,
  RECALL_LIMIT,
  RECALL_SYSTEM,
  recallPrompt,
  SCREENSHOT_SEND_WIDTH,
  titleKeywords,
  VISUAL_CANDIDATES,
  type RecallPick,
} from './main/recall'
import { Recorder, type Visit } from './main/recorder'
import {
  MATCH_CANDIDATES,
  mergeResults,
  parseRanking,
  rankingPrompt,
  RECENT_CANDIDATES,
  SEMANTIC_LIMIT,
  SEMANTIC_SYSTEM,
} from './main/semantic'
import { needsSummary, parseSummary, SUMMARY_SYSTEM, summaryPrompt } from './main/summarize'
import { parseTopics, TOPIC_BATCH, topicPrompt, topicSystem } from './main/topics'
import { adoptCanonicalLink, canonicalUrl } from './shared/canonical-url'
import { ftsQuery } from './shared/fts-query'
import { readPageMeta, scriptSource, type PageMeta } from './shared/page-meta'

/** Isolated world for history's page script (the agent uses 1001). */
const WORLD_ID = 1002
const TICK_MS = 5_000
const IDLE_SECONDS = 60
const MAX_TEXT = 50_000
const SCREENSHOT_WIDTH = 800
const THUMBNAIL_WIDTH = 320
/** A thumbnail is taken this long after the page loaded, so it had time to paint. */
const THUMBNAIL_DELAY_MS = 400
/** …or this long after the visit started, when no load follows (a tab shown again, in-page). */
const THUMBNAIL_FALLBACK_MS = 3_000
const SUGGEST_LIMIT = 8
const SEARCH_LIMIT = 50
const MODEL_TIMEOUT_MS = 60_000
/** Pages wait this long for others, so that one request asks for the topics of several. */
const TOPIC_DELAY_MS = 60_000
/** …and this long after a request failed (no Claude CLI, no network). */
const TOPIC_RETRY_MS = 10 * 60_000
/** Words of pages from before they were kept, this many at a time so that nothing stutters. */
const TERM_BATCH = 20
const TERM_PAUSE_MS = 100

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function parseId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new TypeError('id must be a positive integer')
  }
  return value
}

export function parseSearch(value: unknown): SearchRequest {
  if (!isRecord(value))
    throw new TypeError(`${channels.search} expects { query, related, bookmarked }`)
  const { query, related, bookmarked } = value
  if (typeof query !== 'string' || query.length > MAX_QUERY) {
    throw new TypeError(`query must be a string of up to ${MAX_QUERY} characters`)
  }
  if (typeof related !== 'boolean') throw new TypeError('related must be a boolean')
  if (typeof bookmarked !== 'boolean') throw new TypeError('bookmarked must be a boolean')
  return { query, related, bookmarked }
}

export function parseNote(value: unknown): string | null {
  if (value === null) return null
  if (typeof value !== 'string' || value.length > MAX_NOTE) {
    throw new TypeError(`a note is a string of up to ${MAX_NOTE} characters, or null`)
  }
  return value
}

export function parseOpen(value: unknown): OpenRequest {
  if (value === undefined) return {}
  if (!isRecord(value)) throw new TypeError('expected { query?, note? }')
  const request: OpenRequest = {}
  for (const key of Object.keys(value)) {
    if (key !== 'query' && key !== 'note') throw new TypeError(`unknown field ${key}`)
  }
  if (value['query'] !== undefined) {
    if (typeof value['query'] !== 'string' || value['query'].length > MAX_QUERY) {
      throw new TypeError('query must be a short string')
    }
    request.query = value['query']
  }
  if (value['note'] !== undefined) {
    if (typeof value['note'] !== 'boolean') throw new TypeError('note must be a boolean')
    request.note = value['note']
  }
  return request
}

const SKETCH_PREFIX = 'data:image/jpeg;base64,'
/** Same limit as the prompt's image attachments. */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const IMAGE_WIDTH = 800

/** An image the user attached, as a JPEG sketch data URL (PNG or JPEG only). */
export function attachedImageSketch(image: AttachedImage): string {
  if (image.mediaType !== 'image/png' && image.mediaType !== 'image/jpeg') {
    throw new TypeError(
      `Only PNG or JPEG images can be recalled by; this one is ${image.mediaType}.`,
    )
  }
  if (image.data.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4) {
    throw new TypeError('The attached image is larger than 5 MB.')
  }
  const decoded = nativeImage.createFromBuffer(Buffer.from(image.data, 'base64'))
  if (decoded.isEmpty()) throw new TypeError('The attached image could not be read.')
  const scaled =
    decoded.getSize().width > IMAGE_WIDTH ? decoded.resize({ width: IMAGE_WIDTH }) : decoded
  const sketch = `${SKETCH_PREFIX}${scaled.toJPEG(75).toString('base64')}`
  if (sketch.length > MAX_SKETCH) throw new TypeError('The attached image is too detailed.')
  return sketch
}

const RANGE_MS = { '24h': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000 } as const

export function parseMapRequest(value: unknown): MapRequest {
  if (!isRecord(value)) throw new TypeError(`${channels.map} expects { range, text }`)
  for (const key of Object.keys(value)) {
    if (key !== 'range' && key !== 'text') throw new TypeError(`unknown field ${key}`)
  }
  const { range, text } = value
  if (!MAP_RANGES.includes(range as MapRange)) {
    throw new TypeError(`range must be one of ${MAP_RANGES.join(', ')}`)
  }
  if (typeof text !== 'string' || text.length > MAX_MAP_TEXT) {
    throw new TypeError(`text must be a string of up to ${MAX_MAP_TEXT} characters`)
  }
  return { range: range as MapRange, text: text.trim() }
}

export function parseRecallRequest(value: unknown): RecallRequest {
  if (!isRecord(value)) throw new TypeError(`${channels.recall} expects { query, sketch }`)
  for (const key of Object.keys(value)) {
    if (key !== 'query' && key !== 'sketch') throw new TypeError(`unknown field ${key}`)
  }
  const { query, sketch } = value
  if (typeof query !== 'string' || query.length > MAX_QUERY) {
    throw new TypeError(`query must be a string of up to ${MAX_QUERY} characters`)
  }
  if (sketch !== null) {
    if (
      typeof sketch !== 'string' ||
      sketch.length > MAX_SKETCH ||
      !sketch.startsWith(SKETCH_PREFIX) ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(sketch.slice(SKETCH_PREFIX.length))
    ) {
      throw new TypeError(
        `sketch must be a JPEG data URL of up to ${MAX_SKETCH} characters, or null`,
      )
    }
  }
  if (!query.trim() && sketch === null) throw new TypeError('recall needs a query or a sketch')
  return { query: query.trim(), sketch }
}

function parseSettingsUpdate(value: unknown): Partial<HistorySettings> {
  if (!isRecord(value)) throw new TypeError('expected a settings object')
  for (const key of Object.keys(value)) {
    if (key !== 'summaries' && key !== 'topics') throw new TypeError(`unknown setting ${key}`)
    if (typeof value[key] !== 'boolean') throw new TypeError(`${key} must be a boolean`)
  }
  return value as Partial<HistorySettings>
}

function parseStoredSettings(raw: unknown): HistorySettings {
  if (!isRecord(raw)) throw new TypeError('settings must be an object')
  return { summaries: raw['summaries'] === true, topics: raw['topics'] !== false }
}

/** A page as the assistant's search_history tool gets it: no ids, snippet marks as «». */
export function historyHit(page: HistoryPage): HistoryHit {
  return {
    title: page.title,
    url: page.url,
    lastVisitAt: page.lastVisitAt,
    visitCount: page.visitCount,
    note: page.note,
    description: page.description,
    summary: page.summary,
    snippet: page.snippet
      ? page.snippet.replaceAll(SNIPPET_START, '«').replaceAll(SNIPPET_END, '»')
      : null,
  }
}

const withTimeout = () => AbortSignal.timeout(MODEL_TIMEOUT_MS)

const clearedListeners = new Set<(all: boolean) => void>()

/** Called after the user clears browsing history (`all`: noted pages too). For stacks. */
export function onHistoryCleared(listener: (all: boolean) => void): () => void {
  clearedListeners.add(listener)
  return () => clearedListeners.delete(listener)
}

const deletedListeners = new Set<(key: string) => void>()

/** Called with a page's key (`pageKey`) after the user deletes it from history. For stacks. */
export function onPageDeleted(listener: (key: string) => void): () => void {
  deletedListeners.add(listener)
  return () => deletedListeners.delete(listener)
}

const movedListeners = new Set<(from: string, to: string) => void>()

/** Called when a page named its canonical address: history keeps it under key `to` now. */
export function onPageMoved(listener: (from: string, to: string) => void): () => void {
  movedListeners.add(listener)
  return () => movedListeners.delete(listener)
}

/** The address history keeps a page under; addresses it doesn't store stay as they are. */
export const pageKey = (url: string): string => canonicalUrl(url) ?? url

let pictures: ((key: string) => string | null) | null = null

/**
 * The picture of the page with this key (its thumbnail, or else its screenshot) as a
 * `data:image/jpeg` URL; null if history has none.
 */
export function pagePicture(key: string): string | null {
  return pictures?.(key) ?? null
}

let topicReader: ((keys: string[]) => string[]) | null = null

/**
 * What the pages with these keys (`pageKey`) are about, as text to search in: note, topics,
 * summary, description and most used words, prepared when the page was visited. For stacks.
 */
export function pageTopics(keys: string[]): string[] {
  return topicReader?.(keys) ?? keys.map(() => '')
}

/** What scripts may read; pages with password or card fields are left out of all of it. */
export interface HistoryReader {
  /** The visits from `from` up to `to` (epoch milliseconds), newest first. */
  visits(from: number, to: number, limit: number): VisitRow[]
  bookmarks(): BookmarkRow[]
  /** Whether the page is known to have such fields. */
  isSensitive(url: string): boolean
}

let reader: HistoryReader | null = null

/** For the scripts feature; null before history is registered and while the app quits. */
export function getHistoryReader(): HistoryReader | null {
  return reader
}

/** Visits read from another browser's export: raw addresses, epoch milliseconds. */
export interface ImportedVisit {
  url: string
  title: string
  at: number
}

export interface ImportedVisits {
  visitsImported: number
  pagesCreated: number
  pagesUpdated: number
  /** Visits already in history (same page and time). */
  duplicates: number
  /** Addresses history doesn't store (not http(s), too long). */
  invalid: number
}

let visitImporter: ((visits: ImportedVisit[]) => ImportedVisits) | null = null

/**
 * Adds visits to history (all or nothing; once per canonical URL and time); for the import
 * feature. Throws before history is registered.
 */
export function importVisits(visits: ImportedVisit[]): ImportedVisits {
  if (!visitImporter) throw new Error('Browsing history is not available.')
  return visitImporter(visits)
}

export function register({ window, ipc, everyWindow, fileMenu }: MainContext): void {
  const userData = app.getPath('userData')
  const db = openOrSetAside(join(userData, 'history.sqlite'), (file) => new HistoryDb(file))
  const settings = createJsonStore(join(userData, 'history-settings.json'), {
    parse: parseStoredSettings,
    fallback: (): HistorySettings => ({ summaries: false, topics: true }),
  })

  /** Reads metadata and text of the page view, if it still shows `visit`. */
  const readMeta = async (visit: Visit): Promise<PageMeta | null> => {
    const contents = getTabs()?.attended().contents
    if (!contents || recorder.visit()?.visitId !== visit.visitId) return null
    // History knows a page by its own words, not by those of its translation.
    if (translationIn(contents.getURL()) !== null) return null
    try {
      const meta = (await contents.executeJavaScriptInIsolatedWorld(WORLD_ID, [
        { code: scriptSource(readPageMeta, { maxText: MAX_TEXT, maxField: 1000 }) },
      ])) as PageMeta
      // A sign-in page stays sensitive when its password field is switched to plain text.
      if (!meta.sensitive && (await filledPassword(contents)).held) {
        meta.sensitive = true
        meta.text = ''
      }
      // The page may have changed while the scripts ran.
      return recorder.visit()?.visitId === visit.visitId ? meta : null
    } catch (error) {
      console.warn('Could not read page metadata', error)
      return null
    }
  }

  /** Stores metadata; applies the page's rel=canonical. Returns the visit's (new) page id. */
  const storeMeta = (visit: Visit, meta: PageMeta): number => {
    let pageId = visit.pageId
    const adopted = adoptCanonicalLink(visit.url, meta.canonicalLink)
    if (adopted !== null) {
      pageId = db.moveVisit(visit.visitId, adopted)
      recorder.moved(visit.visitId, pageId, adopted)
      for (const listener of movedListeners) listener(visit.url, adopted)
    }
    db.setMeta(pageId, meta, Date.now())
    if (settings.get().topics && db.queueTopics(pageId, Date.now())) scheduleTopics()
    return pageId
  }

  /** A JPEG of the page view, if it still shows `visit`. */
  const capture = async (visit: Visit, maxWidth: number, quality: number) => {
    const showsVisit = () => recorder.visit()?.visitId === visit.visitId
    const contents = getTabs()?.attended().contents
    if (!contents || !showsVisit()) return null
    const image = await contents.capturePage()
    // Another page may have come up meanwhile.
    if (image.isEmpty() || !showsVisit()) return null
    const { width } = image.getSize()
    return (width > maxWidth ? image.resize({ width: maxWidth }) : image).toJPEG(quality)
  }

  const captureScreenshot = async (visit: Visit, pageId: number): Promise<string | null> => {
    const jpeg = await capture(visit, SCREENSHOT_WIDTH, 70)
    if (!jpeg) return null
    db.setScreenshot(pageId, jpeg, Date.now())
    return jpeg.toString('base64')
  }

  /** Takes the visit's thumbnail; the metadata read first says whether the page is sensitive. */
  const takeThumbnail = async (visit: Visit) => {
    const stored = await refreshMeta(visit)
    if (!stored || stored.meta.sensitive) return
    try {
      if (!db.needsThumbnail(stored.pageId, Date.now())) return
      const jpeg = await capture(visit, THUMBNAIL_WIDTH, 60)
      if (!jpeg) return
      db.setThumbnail(stored.pageId, jpeg, Date.now())
      changed()
    } catch (error) {
      console.warn('Could not take a thumbnail', error)
    }
  }

  let thumbnailTimer: ReturnType<typeof setTimeout> | undefined
  const scheduleThumbnail = (visit: Visit, delay: number) => {
    clearTimeout(thumbnailTimer)
    thumbnailTimer = setTimeout(() => void takeThumbnail(visit), delay)
  }

  // Topics by the model (ADR 0032): several pages per request, in the background.
  let topicTimer: ReturnType<typeof setTimeout> | null = null
  let askingTopics = false
  let quitting = false
  const scheduleTopics = (delay = TOPIC_DELAY_MS) => {
    if (!askingTopics) topicTimer ??= setTimeout(() => void askTopics(), delay)
  }
  const askTopics = async () => {
    topicTimer = null
    if (!settings.get().topics) return
    askingTopics = true
    let next = TOPIC_DELAY_MS
    try {
      const pages = db.queuedTopics(TOPIC_BATCH)
      if (pages.length === 0) return
      const answer = await complete({
        system: topicSystem(browserLanguage()),
        text: topicPrompt(pages),
        signal: withTimeout(),
      })
      if (quitting) return
      const topics = parseTopics(answer.text, pages.length)
      pages.forEach((page, index) => db.setTopics(page, topics.get(index + 1) ?? null, Date.now()))
    } catch (error) {
      console.warn('Could not name the topics of visited pages', error)
      next = TOPIC_RETRY_MS
    } finally {
      askingTopics = false
      if (!quitting && settings.get().topics && db.queuedTopics(1).length > 0) scheduleTopics(next)
    }
  }
  let termTimer: ReturnType<typeof setTimeout>
  const fillTerms = () => {
    try {
      if (db.fillTerms(TERM_BATCH) === TERM_BATCH) termTimer = setTimeout(fillTerms, TERM_PAUSE_MS)
    } catch (error) {
      console.warn('Could not prepare the words of visited pages', error)
    }
  }
  termTimer = setTimeout(fillTerms, TERM_PAUSE_MS)
  if (settings.get().topics && db.queuedTopics(1).length > 0) scheduleTopics()

  // One summary at a time, in the order pages reached high dwell.
  let summaries = Promise.resolve()
  const summarize = (pageId: number, screenshot: string | null) => {
    summaries = summaries.then(async () => {
      // The database may be closed (quit) or the page deleted by now.
      let source: ReturnType<typeof db.summarySource> = null
      try {
        source = db.summarySource(pageId)
      } catch {
        return
      }
      if (!source || !needsSummary(source, Date.now())) return
      try {
        const answer = await complete({
          system: SUMMARY_SYSTEM,
          text: summaryPrompt(source),
          ...(screenshot && { imageJpegBase64: screenshot }),
          signal: withTimeout(),
        })
        const parsed = parseSummary(answer.text)
        if (!parsed) return
        db.setSummary(
          pageId,
          { ...parsed, model: answer.model, textHash: source.textHash },
          Date.now(),
        )
      } catch (error) {
        console.warn(`Could not summarise ${source.url}`, error)
      }
    })
  }

  /** Reads and stores the page's metadata; returns it with the visit's page id. */
  const refreshMeta = async (visit: Visit) => {
    const meta = await readMeta(visit)
    if (!meta) return null
    try {
      return { meta, pageId: storeMeta(visit, meta) }
    } catch (error) {
      // The page was deleted from history meanwhile, say.
      console.warn('Could not store page metadata', error)
      return null
    }
  }

  const onHighDwell = async (visit: Visit) => {
    const stored = await refreshMeta(visit)
    if (!stored) return
    const { meta, pageId } = stored
    if (meta.sensitive) return
    let screenshot: string | null = null
    try {
      if (db.needsScreenshot(pageId, Date.now())) {
        screenshot = await captureScreenshot(visit, pageId)
      }
    } catch (error) {
      console.warn('Could not capture the page', error)
    }
    if (settings.get().summaries) summarize(pageId, screenshot)
  }

  const recorder = new Recorder({
    db,
    now: Date.now,
    setTimer: (callback, ms) => setTimeout(callback, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    onHighDwell: (visit) => void onHighDwell(visit),
    // Metadata is read when a page loads or a single-page app changes page, and again at high
    // dwell (content rendered late, the text of a page the user stayed on).
    onVisitStarted: (visit, transition) => {
      if (transition === 'in_page') void refreshMeta(visit)
      scheduleThumbnail(visit, THUMBNAIL_FALLBACK_MS)
    },
  })

  /** The page is on screen: a new visit, unless it is the one being recorded. */
  const lookedAt = (address: string) => {
    const url = canonicalUrl(address)
    if (url === null || recorder.visit()?.url === url) return
    recorder.navigated(address, 200, 'back_forward')
  }
  // Visits follow the tab the user looks at, in the window that has or last had the focus:
  // background tabs, and pages that change in another window, aren't recorded until they're shown.
  onPageEvent((event) => {
    if (event.tabId !== getTabs()?.attended().tabId) return
    switch (event.type) {
      case 'activated':
        return lookedAt(event.url)
      case 'attended': {
        lookedAt(event.url)
        refreshActivity()
        // It may have loaded while another window was looked at.
        const visit = recorder.visit()
        if (!visit || event.loading) return
        if (event.title) recorder.title(event.title)
        void refreshMeta(visit)
        scheduleThumbnail(visit, THUMBNAIL_DELAY_MS)
        return
      }
      case 'navigated':
        recorder.navigated(event.url, event.status, event.transition)
        return
      case 'navigated-in-page':
        recorder.navigatedInPage(event.url, event.sinceInputMs)
        return
      case 'title':
        recorder.title(event.title)
        return
      case 'loaded': {
        const visit = recorder.visit()
        if (visit) {
          void refreshMeta(visit)
          scheduleThumbnail(visit, THUMBNAIL_DELAY_MS)
        }
        return
      }
    }
  })

  // Dwell counts while the window is focused and shown and the user isn't idle or locked away.
  let locked = false
  const refreshActivity = () => {
    if (window.isDestroyed()) return
    const looked = getTabs()?.attended().window ?? window
    const shown = !looked.isDestroyed() && looked.isVisible() && !looked.isMinimized()
    const idle = powerMonitor.getSystemIdleTime() >= IDLE_SECONDS
    recorder.setActive(shown && looked.isFocused() && !idle && !locked)
  }
  for (const event of ['focus', 'blur', 'minimize', 'restore', 'show', 'hide'] as const) {
    window.on(event as 'focus', refreshActivity)
  }
  powerMonitor.on('lock-screen', () => {
    locked = true
    refreshActivity()
  })
  powerMonitor.on('unlock-screen', () => {
    locked = false
    refreshActivity()
  })
  powerMonitor.on('suspend', () => recorder.setActive(false))
  const ticker = setInterval(() => {
    if (window.isDestroyed()) return
    refreshActivity()
    recorder.tick()
  }, TICK_MS)
  app.on('will-quit', () => {
    visitImporter = null
    pictures = null
    topicReader = null
    reader = null
    quitting = true
    clearTimeout(termTimer)
    if (topicTimer !== null) clearTimeout(topicTimer)
    clearInterval(ticker)
    clearTimeout(thumbnailTimer)
    recorder.dispose()
    settings.flush()
    db.close()
  })

  const changed = () => ipc.send(channels.changed, null)

  const dataUrl = (jpeg: Uint8Array | null) =>
    jpeg ? `data:image/jpeg;base64,${Buffer.from(jpeg).toString('base64')}` : null
  topicReader = (keys) => db.topics(keys)
  reader = {
    visits: (from, to, limit) => db.visitsBetween(from, to, limit),
    bookmarks: () => db.bookmarked(),
    isSensitive: (url) => db.isSensitive(pageKey(url)),
  }
  pictures = (key) => {
    const id = db.pageIdOf(key)
    return id === null ? null : dataUrl(db.thumbnail(id) ?? db.screenshot(id))
  }

  visitImporter = (visits) => {
    const canonical: ImportedVisit[] = []
    for (const visit of visits) {
      const url = canonicalUrl(visit.url)
      if (url !== null) canonical.push({ ...visit, url })
    }
    const added = db.importVisits(canonical)
    if (added.visitsImported > 0) changed()
    return { ...added, invalid: visits.length - canonical.length }
  }

  const textSearch = (query: string, bookmarked: boolean) =>
    db.search(ftsQuery(query), { bookmarked, limit: SEARCH_LIMIT })

  /** Pages the selected model finds related to `query`, best first; rejects if it can't. */
  const relatedPages = async (query: string, bookmarked: boolean): Promise<string[]> => {
    const or = ftsQuery(query, 'or')
    const matched = or
      ? db.search(or, { bookmarked, limit: MATCH_CANDIDATES }).map((p) => p.id)
      : []
    const ids = [...new Set([...matched, ...db.recentDescribed(RECENT_CANDIDATES)])]
    const candidates = db.candidates(ids).filter((page) => !bookmarked || page.note !== null)
    if (candidates.length === 0) return []
    const answer = await complete({
      system: SEMANTIC_SYSTEM,
      text: rankingPrompt(query, candidates),
      signal: withTimeout(),
    })
    const ranked = parseRanking(answer.text, new Set(candidates.map((page) => page.id)))
    if (ranked === null) throw new Error('the model did not answer with a list of pages')
    const urls = new Map(candidates.map((page) => [page.id, page.url]))
    return ranked.map((id) => urls.get(id)!)
  }

  /** The word matches, merged with the related pages that are still in history. */
  const merged = (query: string, bookmarked: boolean, related: string[]): HistoryPage[] => {
    const ids = related.flatMap((url) => db.pageIdOf(url) ?? [])
    return mergeResults(textSearch(query, bookmarked), db.pages(ids, bookmarked))
  }

  const fullSearch = async (
    query: string,
    bookmarked: boolean,
    onRelated?: (urls: string[]) => void,
  ): Promise<SearchResult> => {
    // Nothing to relate to (all bookmarks): the same list every time, without the model.
    if (!query) return { pages: textSearch(query, bookmarked) }
    let related: string[]
    try {
      related = await relatedPages(query, bookmarked)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      return {
        pages: textSearch(query, bookmarked),
        notice: `Could not look for related pages (${reason}); showing pages with these words.`,
      }
    }
    onRelated?.(related)
    return { pages: merged(query, bookmarked, related) }
  }

  // The panel's last answer from the model, so the list can be refreshed (a note, a deleted page)
  // without asking again. By URL: SQLite may give a deleted page's id to a new one.
  let lastRelated: { query: string; bookmarked: boolean; urls: string[] } | null = null

  const panelSearch = ({
    query: raw,
    related,
    bookmarked,
  }: SearchRequest): SearchResult | Promise<SearchResult> => {
    const query = raw.trim()
    if (related && query) {
      return fullSearch(query, bookmarked, (urls) => {
        lastRelated = { query, bookmarked, urls }
      })
    }
    const known = lastRelated?.query === query && lastRelated.bookmarked === bookmarked
    return { pages: merged(query, bookmarked, known ? lastRelated!.urls : []) }
  }

  // The assistant's search_history tool runs the same search as the history panel.
  provideHistorySearch({
    search: async (query, bookmarked) => {
      const { pages, notice } = await fullSearch(query, bookmarked)
      return {
        pages: pages.slice(0, SEMANTIC_LIMIT).map(historyHit),
        ...(notice && { notice }),
      }
    },
    // Defined below; only called once a run uses recall_history.
    recall: (request, signal) => assistantRecall(request, signal),
  })

  /** The page of history an address in a tab belongs to: the page on screen may have moved to its rel=canonical. */
  const pageIdAt = (address: string): number | null => {
    const url = canonicalUrl(address)
    if (url === null) return null
    const known = db.pageIdOf(url)
    if (known !== null) return known
    const visit = recorder.visit()
    const path = (href: string) => href.replace(/[?#].*$/, '')
    return visit && path(visit.url) === path(url) ? visit.pageId : null
  }

  // Pages the user adds to a request. Private pages have no text here.
  providePageText((address) => {
    const pageId = pageIdAt(address)
    return (pageId !== null && db.summarySource(pageId)?.text) || null
  })

  // The assistant's add_bookmark and /bookmark only ever add to a note.
  provideBookmarks({
    add: (address, note, shownTitle) => {
      let pageId = pageIdAt(address)
      const url = canonicalUrl(address)
      // On screen in a window the user isn't in: not recorded yet.
      if (pageId === null && url !== null && shownTitle !== undefined) {
        const visit = { url, title: shownTitle, transition: 'link', referrerPageId: null } as const
        pageId = db.startVisit({ ...visit, at: Date.now() }).pageId
      }
      const page = pageId === null ? null : db.page(pageId)
      if (!page) return null
      if (page.note !== null && !note) return 'kept'
      const added = note || page.title || page.url
      const text = page.note === null ? added : `${page.note}\n${added}`
      db.setNote(page.id, parseNote(text), Date.now())
      changed()
      return page.note === null ? 'bookmarked' : 'added'
    },
  })

  /** A stored screenshot, scaled down to send to the model, base64; null if there's none. */
  const smallScreenshot = (pageId: number): string | null => {
    const jpeg = db.screenshot(pageId)
    if (!jpeg) return null
    const image = nativeImage.createFromBuffer(Buffer.from(jpeg))
    if (image.isEmpty()) return null
    const small =
      image.getSize().width > SCREENSHOT_SEND_WIDTH
        ? image.resize({ width: SCREENSHOT_SEND_WIDTH })
        : image
    return small.toJPEG(60).toString('base64')
  }

  const recalled = (picks: RecallPick[]): RecalledPage[] => {
    const byId = new Map(picks.map((pick) => [pick.id, pick]))
    return db.pages(picks.map((pick) => pick.id)).map((page) => {
      const pick = byId.get(page.id)!
      return { ...page, score: pick.score, keywords: pick.keywords }
    })
  }

  // The Recall page and the assistant each have at most one recall in flight; a new one replaces
  // only its own.
  const recalling = new Map<'ui' | 'assistant', AbortController>()

  const recall = async (
    { query, sketch }: RecallRequest,
    owner: 'ui' | 'assistant' = 'ui',
    signal?: AbortSignal,
  ): Promise<RecallResult> => {
    recalling.get(owner)?.abort()
    const controller = new AbortController()
    recalling.set(owner, controller)
    signal?.addEventListener('abort', () => controller.abort(), { once: true })
    if (signal?.aborted) controller.abort()
    const view = sketch ? 'images' : 'words'
    const or = query ? ftsQuery(query, 'or') : null
    const matched = or
      ? db.search(or, { bookmarked: false, limit: MATCH_CANDIDATES }).map((p) => p.id)
      : []
    const visual = sketch ? db.recentWithScreenshot(VISUAL_CANDIDATES) : []
    const ids = [...new Set([...matched, ...visual, ...db.recentDescribed(RECENT_CANDIDATES)])]
    const candidates = db.candidates(ids)
    if (candidates.length === 0) {
      if (recalling.get(owner) === controller) recalling.delete(owner)
      return { view, pages: [], keywords: [] }
    }
    try {
      const images = sketch
        ? [
            { label: 'Sketch:', jpegBase64: sketch.slice(SKETCH_PREFIX.length) },
            ...candidates
              .filter((page) => page.hasScreenshot)
              .flatMap((page) => {
                const jpegBase64 = smallScreenshot(page.id)
                return jpegBase64 ? [{ label: `Screenshot of page ${page.id}:`, jpegBase64 }] : []
              })
              .slice(0, MAX_SCREENSHOTS),
          ]
        : []
      const answer = await complete({
        system: RECALL_SYSTEM,
        text: recallPrompt(query, candidates, sketch !== null),
        ...(images.length > 0 && { images }),
        signal: AbortSignal.any([controller.signal, withTimeout()]),
      })
      const parsed = parseRecall(answer.text, new Set(candidates.map((page) => page.id)))
      if (parsed === null) throw new Error('the model did not answer with a list of pages')
      return {
        view: parsed.view ?? view,
        pages: recalled(parsed.pages),
        keywords: aggregateKeywords(parsed.pages),
      }
    } catch (error) {
      if (controller.signal.aborted) return { view, pages: [], keywords: [] }
      const reason = error instanceof Error ? error.message : String(error)
      if (!query) return { view, pages: [], keywords: [], notice: `Recall failed (${reason}).` }
      const pages = textSearch(query, false).slice(0, RECALL_LIMIT)
      const picks = pages.map((page, index) => ({
        id: page.id,
        score: 1 - index / Math.max(pages.length, 1),
        keywords: titleKeywords(page.title),
      }))
      return {
        view,
        pages: recalled(picks),
        keywords: aggregateKeywords(picks),
        notice: `Recall by meaning failed (${reason}); showing text matches.`,
      }
    } finally {
      if (recalling.get(owner) === controller) recalling.delete(owner)
    }
  }

  /** The assistant's recall_history: Recall, optionally by an attached image, shown on request. */
  const assistantRecall = async (
    request: {
      query: string
      image: AttachedImage | null
      view: 'words' | 'images' | null
      show: boolean
    },
    signal?: AbortSignal,
  ): Promise<HistoryRecall> => {
    const query = request.query.trim().slice(0, MAX_QUERY)
    const sketch = request.image ? attachedImageSketch(request.image) : null
    if (!query && !sketch) throw new TypeError('Recall needs a query or an image.')
    const result = await recall({ query, sketch }, 'assistant', signal)
    if (signal?.aborted) throw new Error('Recall was stopped.')
    if (request.show) {
      ipc.send(channels.recallShown, {
        query,
        result,
        view: request.view ?? result.view,
        byImage: sketch !== null,
      } satisfies RecallShown)
    }
    return {
      view: result.view,
      pages: result.pages.map((page) => ({
        title: page.title,
        url: page.url,
        lastVisitAt: page.lastVisitAt,
        score: page.score,
        keywords: page.keywords,
        note: page.note,
      })),
      keywords: result.keywords.map(({ text, weight }) => ({ text, weight })),
      ...(result.notice && { notice: result.notice }),
    }
  }

  // The prompt of every window suggests pages, writes notes and runs the /history commands; the
  // pages those open show in the browser window.
  everyWindow.handle(channels.suggest, (text) => {
    if (typeof text !== 'string' || text.length > MAX_QUERY) {
      throw new TypeError(`${channels.suggest} expects a short string`)
    }
    return db.suggest(text, SUGGEST_LIMIT, Date.now())
  })
  ipc.handle(channels.search, (value): SearchResult | Promise<SearchResult> => {
    return panelSearch(parseSearch(value))
  })
  ipc.handle(channels.screenshot, (id) => {
    const pageId = parseId(id)
    return dataUrl(db.screenshot(pageId) ?? db.thumbnail(pageId))
  })
  everyWindow.handle(channels.current, () => {
    const visit = recorder.visit()
    return visit ? db.page(visit.pageId) : null
  })
  everyWindow.handle(channels.setNote, (id, note) => {
    if (!db.setNote(parseId(id), parseNote(note), Date.now())) {
      throw new TypeError('That page is no longer in history.')
    }
    changed()
  })
  ipc.handle(channels.delete, (id) => {
    const pageId = parseId(id)
    const url = db.page(pageId)?.url
    db.delete(pageId)
    if (url !== undefined) for (const listener of deletedListeners) listener(url)
    changed()
  })
  everyWindow.handle(channels.clear, (all) => {
    if (typeof all !== 'boolean') throw new TypeError(`${channels.clear} expects a boolean`)
    recorder.dispose()
    db.clear(all)
    lastRelated = null
    changed()
    for (const listener of clearedListeners) listener(all)
  })
  everyWindow.handle(channels.settings, () => settings.get())
  everyWindow.handle(channels.updateSettings, (value) => {
    settings.set({ ...settings.get(), ...parseSettingsUpdate(value) })
    if (!settings.get().topics) db.clearTopicQueue()
    ipc.send(channels.settingsChanged, settings.get())
    return settings.get()
  })
  onPageArea((area) =>
    area.ipc.handle(channels.requestOpen, (value) => {
      const request = parseOpen(value)
      // A note is written beside its page.
      const target = request.note ? area.ipc : ipc
      target.send(channels.open, request)
    }),
  )
  ipc.handle(channels.recall, (value) => recall(parseRecallRequest(value)))
  ipc.handle(channels.map, (value): MapResult => {
    const { range, text } = parseMapRequest(value)
    const since = range === 'all' ? null : Date.now() - RANGE_MS[range]
    const { rows, total } = db.mapPages(since, text, MAP_LIMIT)
    return buildMap(rows, db.follows(rows.map((row) => row.id)), total)
  })
  everyWindow.handle(channels.requestMap, () => ipc.send(channels.openMap, null))
  ipc.handle(channels.cancelRecall, () => {
    recalling.get('ui')?.abort()
  })
  everyWindow.handle(channels.requestRecall, (query) => {
    if (typeof query !== 'string' || query.length > MAX_QUERY) {
      throw new TypeError(`${channels.requestRecall} expects a short string`)
    }
    ipc.send(channels.openRecall, query)
  })

  fileMenu.push({
    id: 'note-page',
    label: 'Note This Page…',
    accelerator: 'CmdOrCtrl+D',
    click: () => {
      const area = focusedPageArea()
      area?.window.webContents.focus()
      area?.ipc.send(channels.open, { note: true } satisfies OpenRequest)
    },
  })
  fileMenu.push({
    id: 'recall',
    label: 'Recall from History…',
    accelerator: 'CmdOrCtrl+Shift+Y',
    click: () => {
      window.webContents.focus()
      ipc.send(channels.openRecall, '')
    },
  })
}
