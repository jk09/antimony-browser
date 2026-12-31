import type { WebContents } from 'electron'
import type { StackPort } from '../../agent/main'
import type { HistoryReader } from '../../history/main'
import { filledPassword } from '../../passwords/main'
import type { ScriptReads } from '../ipc'
import type { ScriptNeeds } from '../shared/definition'
import { checkDeclared, parsePeriod, type Request } from '../shared/requests'
import { readForScript, scriptSource, type PageText } from '../shared/page-text'

/** Isolated world for reading the page a script asked for. */
const WORLD_ID = 1009
export const MAX_VISITS = 50_000
const MAX_PAGE_TEXT = 200_000
const MAX_LINKS = 2000

/** The shown page as a script gets it; rejects with a TypeError the script and the model can read. */
export async function readShownPage(contents: WebContents | null): Promise<PageText> {
  if (!contents) throw new TypeError('No web page is shown.')
  const text = (await contents.executeJavaScriptInIsolatedWorld(WORLD_ID, [
    { code: scriptSource(readForScript, { maxText: MAX_PAGE_TEXT, maxLinks: MAX_LINKS }) },
  ])) as PageText
  if (text.sensitive || (await filledPassword(contents)).held) {
    throw new TypeError('The page has a password or card field, so scripts can’t read it.')
  }
  return text
}

/** Where the data comes from; the ports are asked anew each time, as they come and go. */
export interface Sources {
  history(): HistoryReader | null
  tabs(): StackPort | null
  /** Read when the run started, if declared. */
  page: PageText | null
}

/**
 * Hands out the browser's data to one run: only what the script declared, never pages with password
 * or card fields. Counts what was read, and remembers every address, exactly as given.
 */
export class DataDesk {
  readonly reads: ScriptReads = {}
  private readonly given = new Set<string>()
  private readonly visits = new Set<number>()

  constructor(
    private readonly needs: ScriptNeeds,
    private readonly sources: Sources,
    private readonly now: number,
  ) {}

  /** Whether the run was given this address (as `new URL` writes it). */
  knows(url: string): boolean {
    return this.given.has(url)
  }

  /** Answers a request for data; undefined if it is none. Throws a TypeError the script gets. */
  answer({ name, args }: Request): unknown {
    switch (name) {
      case 'history.visits':
        return this.listVisits(args)
      case 'bookmarks.list':
        return this.listBookmarks()
      case 'tabs.list':
        return this.listTabs()
      case 'page.read':
        return this.readPage()
    }
  }

  private reader(): HistoryReader {
    const reader = this.sources.history()
    if (!reader) throw new TypeError('The browsing history is not available.')
    return reader
  }

  private give(url: string | null): void {
    if (!url) return
    try {
      this.given.add(new URL(url).href)
    } catch {
      // Nothing to open.
    }
  }

  private listVisits(args: Record<string, unknown>) {
    const { from, to } = parsePeriod(this.needs, args, this.now)
    const rows = this.reader().visits(from, to, MAX_VISITS + 1)
    const cut = rows.length > MAX_VISITS
    if (cut) rows.pop()
    const before = this.reads.visits
    let first = before?.first ?? null
    let last = before?.last ?? null
    const visits = rows.map(({ id, ...visit }) => {
      this.visits.add(id)
      this.give(visit.url)
      this.give(visit.from)
      first = first === null ? visit.at : Math.min(first, visit.at)
      last = last === null ? visit.at : Math.max(last, visit.at)
      return visit
    })
    this.reads.visits = { count: this.visits.size, first, last, cut: cut || !!before?.cut }
    return visits
  }

  private listBookmarks() {
    checkDeclared(this.needs, 'bookmarks')
    const bookmarks = this.reader().bookmarks()
    bookmarks.forEach((bookmark) => this.give(bookmark.url))
    this.reads.bookmarks = bookmarks.length
    return bookmarks
  }

  private listTabs() {
    checkDeclared(this.needs, 'tabs')
    const port = this.sources.tabs()
    if (!port) throw new TypeError('The tabs are not available.')
    const reader = this.reader()
    const tabs = port
      .list()
      .filter((tab) => !tab.script)
      .map((tab) => ({
        name: tab.name,
        folder: tab.folder ?? null,
        current: tab.current,
        pages: tab.pages
          .filter((page) => !reader.isSensitive(page.url))
          .map(({ url, title, ref, depth, active }) => ({ url, title, ref, depth, active })),
      }))
    tabs.forEach((tab) => tab.pages.forEach((page) => this.give(page.url)))
    this.reads.tabs = tabs.length
    return tabs
  }

  private readPage() {
    checkDeclared(this.needs, 'page')
    const { page } = this.sources
    if (!page) throw new TypeError('The page could not be read.')
    const { url, title, text, links } = page
    this.give(url)
    links.forEach((link) => this.give(link.url))
    this.reads.page = title || url
    return { url, title, text, links }
  }
}
