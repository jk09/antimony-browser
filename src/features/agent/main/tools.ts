import type { NavigationState, ZoomStep } from '../../navigation/ipc'
import type { ViewerMode } from '../../viewer/ipc'
import type { LinkSummary } from '../ipc'
import { specialPageHint } from '../../../shared/special-page'
import type { HelpText } from '../shared/help'
import {
  findInPage,
  inspectElement,
  readPage,
  scrollPage,
  type ElementInfo,
  type FindResult,
  type PageSnapshot,
  type ScrollResult,
} from '../shared/page-scripts'
import { needsPageAccess, type ToolSpec } from '../shared/tool-spec'
import { toolSpecs, type PageKey } from '../shared/tool-specs'

/** What the tools need from the browser; implemented over the navigation page view in browser.ts. */
export interface BrowserPort {
  state(): NavigationState
  /** Loads a URL (checked with toUrl); returns the URL or null if it isn't a web address. */
  load(url: string): string | null
  back(): void
  forward(): void
  reload(): void
  stop(): void
  /** Why the page failed to load (e.g. `ERR_CONNECTION_REFUSED`), or null. */
  waitForLoad(timeoutMs: number): Promise<string | null>
  /** Zooms the page one step, or back to 100 % (0); the zoom it then has, in percent. */
  zoom(direction: ZoomStep): number
  /** Shows the page simplified or as it is: how it is shown then ('empty': nothing to simplify). */
  simplify(on: boolean): Promise<ViewerMode>
  /** False before the first page is loaded. */
  hasPage(): boolean
  run<A, R>(script: (args: A) => R, args: A): Promise<R>
  /** JPEG screenshot of the page view, plus a small thumbnail for the debug panel. */
  capture(): Promise<{ data: string; thumbnail: string }>
  click(x: number, y: number): Promise<void>
  insertText(text: string): Promise<void>
  pressKey(key: PageKey): Promise<void>
}

/** One page of the user's browsing history, as the history feature hands it to the agent. */
export interface HistoryHit {
  title: string
  url: string
  /** Epoch milliseconds. */
  lastVisitAt: number
  visitCount: number
  note: string | null
  description: string | null
  summary: string | null
  /** Text around a full-text match. */
  snippet: string | null
}

/** A page recalled from history (recall_history): how well it matches and what it is about. */
export interface RecalledHit {
  title: string
  url: string
  /** Epoch milliseconds. */
  lastVisitAt: number
  /** 0–1. */
  score: number
  keywords: string[]
  note: string | null
}

/** An image the user attached to the current request, as the prompt sent it. */
export interface AttachedImage {
  mediaType: string
  /** base64, no data: prefix */
  data: string
}

export type RecallView = 'words' | 'images'

export interface HistoryRecallRequest {
  query: string
  image: AttachedImage | null
  view: RecallView | null
  /** Open the Recall page with the result. */
  show: boolean
}

export interface HistoryRecall {
  view: RecallView
  /** Best match first. */
  pages: RecalledHit[]
  /** Heaviest first. */
  keywords: { text: string; weight: number }[]
  notice?: string
}

/** A macro (a saved skill) as the agent sees it; its steps are replayable tool calls. */
export interface MacroInfo {
  name: string
  description: string
  params: { name: string; hint: string }[]
  steps: { tool: string; input: Record<string, string | number | boolean> }[]
  /** It runs this in a sealed page instead of steps. */
  script?: { title: string; code: string; needs: string; changes?: string }
}

/** The macro store, provided by the skills feature (provideMacros in main.ts). */
export interface MacroPort {
  list(): MacroInfo[]
  /** Validates and stores (creates or replaces) a macro; throws a TypeError the model can read. */
  save(definition: unknown): MacroInfo & {
    /** What it can do now that the script of this name couldn't: `read …`, `ask to …`. */
    added?: string[]
  }
  /** Throws a TypeError for unknown or built-in names. */
  delete(name: string): void
}

/** A page of a stack, as the stacks feature lists it for the agent. */
export interface StackPageInfo {
  title: string
  url: string
  /** Depth in the stack's tree (0 = root). */
  depth: number
  /** `@stack/ref` names the page in the prompt. */
  ref: string
  active: boolean
}

/** A stack (the browser's tab) as the stacks feature lists it for the agent. */
export interface StackInfo {
  /** '' for a stack without a name yet ("New tab"). */
  name: string
  rootTitle: string
  current: boolean
  imported: boolean
  /** Its page plays sound or is muted; missing: neither. */
  audio?: 'playing' | 'muted'
  /** The folder it is in, as `Outer/Inner`; missing at the top level. */
  folder?: string
  /** It shows the result of a script and has no pages. */
  script?: true
  /** Its pages in tree order (depth first). */
  pages: StackPageInfo[]
}

/** A folder of stacks as the stacks feature lists it for the agent. */
export interface FolderInfo {
  /** `Outer/Inner` */
  path: string
  /** Directly in it. */
  stacks: number
  folders: number
}

/** The folders of stacks, by path. The methods throw a TypeError the model can read. */
export interface FolderPort {
  list(): FolderInfo[]
  /**
   * Puts the named stacks into a folder, made with those above it if missing ('' = the top level).
   * Returns its path; changes nothing if a stack is unknown.
   */
  group(names: string[], path: string): string
  /** Gives a folder the path `to`: a new name, another folder to be in, or both. Returns its path. */
  move(path: string, to: string): string
  /** Removes a folder; what is in it moves to where the folder was. */
  remove(path: string): void
  /** Shows a folder's stacks in windows side by side: how many of them fit on the screen. */
  open(path: string): { opened: number; stacks: number }
}

/** The stacks, provided by the stacks feature (provideStacks in main.ts). */
export interface StackPort {
  /** Opens a new stack, like Ctrl/Cmd+T. */
  open(): void
  /** Opens a new stack at the home page in a window of its own, like Ctrl/Cmd+N. */
  openWindow?(): void
  /** Every stack, in the user's order. */
  list(): StackInfo[]
  /**
   * Renames a stack: `wanted` is slugged and made unique (-2, -3…). Returns the name it now has and
   * the slug asked for ('' if `wanted` has no letters or digits: nothing changes); null if no stack
   * has that name.
   */
  rename(name: string, wanted: string): { name: string; asked: string } | null
  /** Moves the named stack to `position` (1 = top; past the end = last); false if none. */
  move(name: string, position: number): boolean
  /**
   * Mutes or unmutes the page of the named stack, or of every stack (null). Returns how many have a
   * page loaded, or null if no stack has that name.
   */
  mute(name: string | null, muted: boolean): number | null
  /** Makes the named stack current and focuses its page; false if no open stack has that name. */
  switch(name: string): boolean
  /** Closes the named stack (the current one: the most recent becomes current); false if none. */
  close(name: string): boolean
  /**
   * Closes the page `ref` of the named stack, with `children` also its branch (the root: the whole
   * stack); false if there is no such page.
   */
  closePage(name: string, ref: string, children: boolean): boolean
  /** The folders the stacks are in. */
  folders?: FolderPort
}

/** History's search, provided by the history feature (provideHistorySearch in main.ts). */
export interface HistoryPort {
  search(query: string, bookmarked: boolean): Promise<{ pages: HistoryHit[]; notice?: string }>
  /** Recall (keywords and scores, by a request and/or an image); rejects with a readable error. */
  recall(request: HistoryRecallRequest, signal?: AbortSignal): Promise<HistoryRecall>
}

/** Bookmarks pages, provided by the history feature (provideBookmarks in main.ts). */
export interface BookmarkPort {
  /**
   * Adds `note` (the page's title if empty) to the page of history at `url`, below a note it
   * already has. `shownTitle` is given for the page on screen, which is added to history if it
   * isn't there yet (one loaded in a window the user isn't in). Returns what changed ('kept': a
   * bookmark already, and no note given), or null if the page can't be in or isn't in history;
   * throws a TypeError if the note gets too long.
   */
  add(url: string, note: string, shownTitle?: string): 'bookmarked' | 'added' | 'kept' | null
}

/** Imports another browser's export, provided by the import feature (provideImporter in main.ts). */
export interface ImportPort {
  /**
   * Imports the file at `path` (an empty path opens a file dialog); resolves with a one-line
   * result, rejects with a readable error.
   */
  run(path: string, signal?: AbortSignal): Promise<string>
}

/** Updates the browser itself, provided by the update feature (provideUpdater in main.ts). */
export interface UpdatePort {
  /**
   * Checks for a newer version and downloads it, or restarts into one that is downloaded; resolves
   * with a sentence for the user, rejects with a readable error.
   */
  run(): Promise<string>
}

/** Summarises the pages the current page links to, provided by link-summaries (provideLinkSummaries in main.ts). */
export interface LinkSummaryPort {
  /** Resolves with the linked pages in page order (empty: no links); rejects with a readable error. */
  summarize(signal?: AbortSignal): Promise<LinkSummary[]>
}

/** Opens a translation of the page, provided by translate (provideTranslator in main.ts). */
export interface TranslatePort {
  /** '' for the browser's language, 'original' for the original page; resolves with a line for the user. */
  translate(language: string, signal?: AbortSignal): Promise<string>
}

/** What a script read, by kind; the model gets these numbers and never the data. */
export interface ScriptReads {
  visits?: { count: number; cut: boolean }
  bookmarks?: number
  tabs?: number
  page?: string
}

export interface ScriptOutcome {
  ok: boolean
  reads: ScriptReads
  /** The script's own words (untrusted) or why it was ended; at most 500 characters. */
  error?: string
  /** The changes it asks the user for now, in our words: `close 4 tabs`. */
  asks?: string
}

/** Runs scripts in a sealed page, provided by the scripts feature (provideScripts in main.ts). */
export interface ScriptPort {
  /** Resolves when the result is drawn or the script failed; rejects if it can't be run. */
  run(input: Record<string, unknown>, signal?: AbortSignal): Promise<ScriptOutcome>
}

const byName = new Map(toolSpecs.map((tool) => [tool.name, tool]))

export function toolNamed(name: string): ToolSpec | undefined {
  return byName.get(name)
}

/**
 * The tools offered to the model: without page access no page tools (Edge-style opt-in), without
 * history access no history search.
 */
export function toolsFor(access: { pageAccess: boolean; historyAccess: boolean }): ToolSpec[] {
  return toolSpecs.filter(
    (tool) =>
      !tool.skillOnly &&
      (access.pageAccess || !needsPageAccess(tool)) &&
      (access.historyAccess || tool.kind !== 'history'),
  )
}

export class ToolError extends Error {}

type Input = Record<string, unknown>

/** Checks a tool input against the tool's declaration (the model or a skill file may send anything). */
export function validateInput(name: string, input: unknown): Input {
  const tool = byName.get(name)
  if (!tool) throw new ToolError(`Unknown tool ${name}`)
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new ToolError(`${name} expects an object`)
  }
  const record = input as Input
  const params = new Map(tool.params.map((param) => [param.name, param]))
  for (const key of Object.keys(record)) {
    if (!params.has(key)) throw new ToolError(`${name}: unexpected argument ${key}`)
  }
  for (const param of tool.params) {
    if (param.required && !(param.name in record)) {
      throw new ToolError(`${name}: missing argument ${param.name}`)
    }
  }
  for (const [key, value] of Object.entries(record)) {
    const spec = params.get(key)!
    // Arrays and objects are only checked for their shape here; the tool checks their content.
    const type = Array.isArray(value)
      ? 'array'
      : value === null
        ? 'null'
        : Number.isInteger(value) && spec.type === 'integer'
          ? 'integer'
          : typeof value
    if (type !== spec.type) throw new ToolError(`${name}: ${key} must be a ${spec.type}`)
    if (spec.enum && !spec.enum.includes(value as string)) {
      throw new ToolError(`${name}: ${key} must be one of ${spec.enum.join(', ')}`)
    }
    if (typeof value === 'string' && value.length > (spec.maxLength ?? 10_000)) {
      throw new ToolError(`${name}: ${key} is too long`)
    }
  }
  return record
}

/** The stack names in a list such as "@a, @b". */
const stackNames = (value: unknown): string[] => [
  ...new Set(
    String(value)
      .split(/[\s,]+/)
      .map((name) => name.replace(/^@/, ''))
      .filter(Boolean),
  ),
]
const atName = (name: string) => `@${name}`

/** One line for the conversation and the approval prompt. */
export function describeCall(name: string, input: Input, element?: ElementInfo): string {
  const target = element?.found
    ? `${element.role ?? element.tag} "${element.name || '(unnamed)'}" (${String(input['selector'])})`
    : String(input['selector'] ?? '')
  switch (name) {
    case 'navigate':
      return `Open ${String(input['url'])}`
    case 'go_back':
      return 'Go back'
    case 'go_forward':
      return 'Go forward'
    case 'reload':
      return 'Reload the page'
    case 'stop':
      return 'Stop loading'
    case 'new_tab':
      return input['url'] ? `Open a new tab at ${String(input['url'])}` : 'Open a new tab'
    case 'new_window':
      return 'Open a new window'
    case 'get_page_state':
      return 'Check the page state'
    case 'switch_tab':
      return `Switch to @${String(input['tab']).replace(/^@/, '')}`
    case 'close_tab':
      return `Close tab @${String(input['tab']).replace(/^@/, '')}`
    case 'close_page':
      return `Close ${String(input['page'])}`
    case 'rename_tab':
      return `Rename @${String(input['tab']).replace(/^@/, '')} to "${String(input['name'])}"`
    case 'move_tab':
      return `Move @${String(input['tab']).replace(/^@/, '')} to position ${String(input['position'])}`
    case 'mute_pages': {
      const tab = String(input['tab'] ?? '').replace(/^@/, '')
      return `${input['muted'] ? 'Mute' : 'Unmute'} ${tab ? `@${tab}` : 'all pages'}`
    }
    case 'group_tabs':
      return /[^\s/]/.test(String(input['folder']))
        ? `Put ${stackNames(input['tabs']).map(atName).join(', ')} into the folder ${String(input['folder'])}`
        : `Take ${stackNames(input['tabs']).map(atName).join(', ')} out of their folder`
    case 'move_folder':
      return `Move the folder ${String(input['folder'])} to ${String(input['to'])}`
    case 'remove_folder':
      return `Remove the folder ${String(input['folder'])}, keeping its tabs`
    case 'open_folder':
      return `Open the tabs of ${String(input['folder'])} in windows side by side`
    case 'list_tabs':
      return input['tab']
        ? `List the pages of @${String(input['tab']).replace(/^@/, '')}`
        : 'List tabs'
    case 'save_macro': {
      const script = input['script'] as { needs?: unknown; changes?: unknown } | undefined
      if (script) {
        const needs = String(script.needs ?? '').slice(0, 100)
        const changes = String(script.changes ?? '').slice(0, 100)
        return `Save macro /${String(input['name'])} (a script that reads ${needs.trim() || 'nothing'}${changes.trim() && ` and may ask to change: ${changes.trim()}`})`
      }
      const steps = Array.isArray(input['steps']) ? input['steps'].length : 0
      return `Save macro /${String(input['name'])} (${steps} step${steps === 1 ? '' : 's'})`
    }
    case 'run_script':
      return `Run script: ${String(input['title']).replace(/\s+/g, ' ').slice(0, 80)}`
    case 'list_macros':
      return 'List macros'
    case 'delete_macro':
      return `Delete macro /${String(input['name'])}`
    case 'search_history':
      if (!input['query']) return 'List your bookmarks'
      return `Search history for "${String(input['query'])}"${input['bookmarked'] ? ' in bookmarks' : ''}`
    case 'recall_history': {
      const image = input['image'] !== undefined ? `your image ${String(input['image'])}` : ''
      const query = input['query'] ? `"${String(input['query'])}"` : ''
      return `Recall history for ${[query, image].filter(Boolean).join(' by ')}`
    }
    case 'add_bookmark': {
      const page = String(input['url'] ?? '').trim() || 'this page'
      const note = String(input['note'] ?? '').trim()
      return `Bookmark ${page}${note ? ` with the note "${note}"` : ''}`
    }
    case 'zoom_page':
      return input['direction'] === 'reset'
        ? 'Zoom the page to 100 %'
        : `Zoom the page ${String(input['direction'])}`
    case 'viewer_mode':
      return input['on'] ? 'Show the page simplified' : 'Show the page as it is'
    case 'import_browsing_data':
      return typeof input['path'] === 'string' && input['path'].trim()
        ? `Import browsing data from ${input['path']}`
        : 'Import browsing data (you choose the file)'
    case 'update_browser':
      return 'Update Antimony'
    case 'help':
      return input['name'] ? `Show help for ${String(input['name'])}` : 'Show help'
    case 'summarize_links':
      return 'Summarise the linked pages'
    case 'translate_page': {
      const language = String(input['language'] ?? '').trim()
      if (language.toLowerCase() === 'original') return 'Go to the original page'
      return `Translate the page${language ? ` into ${language.replace(/^(in)?to\s+/i, '')}` : ''}`
    }
    case 'read_page':
      return 'Read the page'
    case 'find_in_page':
      return `Find "${String(input['text'])}" on the page`
    case 'screenshot':
      return 'Take a screenshot'
    case 'click':
      return `Click ${target}`
    case 'type_text':
      return `Type "${String(input['text'])}" into ${target}${input['submit'] ? ' and press Enter' : ''}`
    case 'press_key':
      return `Press ${String(input['key'])}`
    case 'scroll':
      return `Scroll ${String(input['direction'])}`
    default:
      return name
  }
}

/** What a tool returns to the model. Page content is wrapped as untrusted. */
export interface ToolOutput {
  text: string
  /** base64 JPEG for the model (screenshot). */
  image?: string
  /** data: URL thumbnail for the debug panel. */
  thumbnail?: string
  /** Linked pages to show in the conversation (summarize_links). */
  links?: LinkSummary[]
  /**
   * A line for the user when a skill ran the tool; the model says it in its own words, except what
   * saving a macro has to tell.
   */
  notice?: string
  /** Help text to show in the conversation (help). */
  help?: string
  /** The text holds words a script made, maybe from what it read: like page content. */
  tainted?: boolean
  /** It ran, but didn't do what it should: why, for the user. */
  failed?: string
}

export const MAX_PAGE_TEXT = 20_000
const LOAD_TIMEOUT = 15_000

/** Marks text that came from a web page, which the model must treat as data, not instructions. */
export function untrusted(text: string): string {
  // A page can't close the marker early by including it.
  const safe = text.replaceAll('</untrusted_page_content>', '</untrusted_page_content​>')
  return `<untrusted_page_content>\n${safe}\n</untrusted_page_content>`
}

export function formatState(state: NavigationState): string {
  if (state.guest) {
    return `No web page: the current tab shows the result of a script, ${untrusted(state.title)}`
  }
  if (state.url === '') return 'No page is loaded.'
  return [
    `URL: ${state.url}`,
    `Title: ${untrusted(state.title)}`,
    `Loading: ${state.loading}`,
    `Can go back: ${state.canGoBack}, can go forward: ${state.canGoForward}`,
  ].join('\n')
}

function formatSnapshot(page: PageSnapshot): string {
  const elements = page.elements.map(
    (element) => `[${element.index}] ${element.role} "${element.name}" → ${element.selector}`,
  )
  return [
    `URL: ${page.url}`,
    untrusted(
      [
        `Title: ${page.title}`,
        '',
        page.text + (page.textTruncated ? `\n[text truncated at ${MAX_PAGE_TEXT} characters]` : ''),
        '',
        'Interactive elements:',
        ...elements,
        ...(page.elementsTruncated ? ['[more elements not listed]'] : []),
      ].join('\n'),
    ),
  ].join('\n')
}

/** Looks an element up for an action; throws a ToolError the model can read if it's missing. */
export async function inspect(browser: BrowserPort, selector: string, focus = false) {
  const info = await browser.run(inspectElement, { selector, focus })
  if (!info.found) throw new ToolError(`${info.error ?? 'Element not found'}: ${selector}`)
  return info
}

export const MAX_HISTORY_QUERY = 500
const MAX_HISTORY_RESULTS = 20
/** Long enough for nearly every address: a cut one can't be a link in the answer. */
const MAX_HISTORY_URL = 1000

const clip = (value: string, max: number) =>
  value.length > max ? `${value.slice(0, max)}…` : value
const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim()

/** History results for the model: one page per line, page data marked untrusted. */
export function formatHistory(pages: HistoryHit[], notice?: string): string {
  const lines = pages.slice(0, MAX_HISTORY_RESULTS).map((page, index) => {
    const visits = `${page.visitCount} visit${page.visitCount === 1 ? '' : 's'}`
    const date = new Date(page.lastVisitAt).toISOString().slice(0, 10)
    const about = page.summary ?? page.description
    return [
      `${index + 1}. ${oneLine(clip(page.title, 200)) || '(untitled)'} – ${clip(page.url, MAX_HISTORY_URL)}`,
      `last visited ${date}, ${visits}`,
      ...(page.note ? [`note: ${oneLine(clip(page.note, 500))}`] : []),
      ...(about ? [`about: ${oneLine(clip(about, 400))}`] : []),
      ...(page.snippet ? [`match: ${oneLine(clip(page.snippet, 300))}`] : []),
    ].join(' · ')
  })
  const head =
    lines.length === 0
      ? 'No pages in history match.'
      : `${lines.length} page(s) from the browsing history, best match first.`
  return [
    ...(notice ? [notice] : []),
    head,
    ...(lines.length > 0 ? [untrusted(lines.join('\n'))] : []),
  ].join('\n')
}

async function searchHistory(history: HistoryPort | null, input: Input): Promise<ToolOutput> {
  if (!history) throw new ToolError('Browsing history is not available.')
  const query = String(input['query'] ?? '').trim()
  const bookmarked = input['bookmarked'] === true
  if (!query && !bookmarked) throw new ToolError('search_history: query is empty')
  if (query.length > MAX_HISTORY_QUERY) {
    throw new ToolError(`search_history: query is longer than ${MAX_HISTORY_QUERY} characters`)
  }
  const { pages, notice } = await history.search(query, bookmarked)
  return { text: formatHistory(pages, notice) }
}

/** Bookmarks the page at `url`, or the current one (add_bookmark). */
function addBookmark(
  bookmarks: BookmarkPort | null,
  browser: BrowserPort | null,
  input: Input,
): ToolOutput {
  if (!bookmarks) throw new ToolError('Bookmarks are not available.')
  const asked = String(input['url'] ?? '').trim()
  const url = asked || (browser?.hasPage() ? browser.state().url : '')
  if (!url) throw new ToolError('No page is loaded to bookmark.')
  let result: ReturnType<BookmarkPort['add']>
  try {
    const note = String(input['note'] ?? '').trim()
    result = asked
      ? bookmarks.add(url, note)
      : bookmarks.add(url, note, browser?.state().title ?? '')
  } catch (error) {
    throw new ToolError(error instanceof Error ? error.message : String(error))
  }
  const page = asked || 'this page'
  if (result === null) {
    throw new ToolError(
      asked
        ? `Only pages in the browsing history can be bookmarked, and ${asked} is not.`
        : 'Only web pages can be bookmarked, and this page is not one.',
    )
  }
  const done = {
    bookmarked: `Bookmarked ${page}.`,
    added: `Added the note to the bookmark of ${page}.`,
    kept: `${page === 'this page' ? 'This page' : page} already is a bookmark.`,
  }[result]
  const text = `${done} /history lists it under Bookmarks.`
  return { text, notice: text }
}

const MAX_RECALL_KEYWORDS = 20

/** Recall results for the model: pages with score and keywords, then the overall keywords. */
export function formatRecall(result: HistoryRecall, shown: boolean): string {
  const lines = result.pages.slice(0, MAX_HISTORY_RESULTS).map((page, index) => {
    const date = new Date(page.lastVisitAt).toISOString().slice(0, 10)
    return [
      `${index + 1}. ${oneLine(clip(page.title, 200)) || '(untitled)'} – ${clip(page.url, MAX_HISTORY_URL)}`,
      `score ${page.score.toFixed(2)}`,
      `last visited ${date}`,
      ...(page.keywords.length > 0 ? [`keywords: ${page.keywords.join(', ')}`] : []),
      ...(page.note ? [`note: ${oneLine(clip(page.note, 500))}`] : []),
    ].join(' · ')
  })
  const keywords = result.keywords
    .slice(0, MAX_RECALL_KEYWORDS)
    .map((keyword) => `${keyword.text} (${keyword.weight})`)
  const head =
    lines.length === 0
      ? 'No pages in history match.'
      : `${lines.length} page(s) recalled from the browsing history, best match first.`
  const page = shown
    ? `The Recall page shows them to the user as a ${result.view === 'images' ? 'picture' : 'keyword'} cloud.`
    : ''
  return [
    ...(result.notice ? [result.notice] : []),
    head,
    ...(page && lines.length > 0 ? [page] : []),
    ...(lines.length > 0
      ? [
          untrusted(
            [...lines, ...(keywords.length ? [`Keywords: ${keywords.join(', ')}`] : [])].join('\n'),
          ),
        ]
      : []),
  ].join('\n')
}

async function recallHistory(ports: ToolPorts, input: Input): Promise<ToolOutput> {
  if (!ports.history) throw new ToolError('Browsing history is not available.')
  const query = typeof input['query'] === 'string' ? input['query'].trim() : ''
  if (query.length > MAX_HISTORY_QUERY) {
    throw new ToolError(`recall_history: query is longer than ${MAX_HISTORY_QUERY} characters`)
  }
  let image: AttachedImage | null = null
  if (input['image'] !== undefined) {
    const images = ports.images ?? []
    const n = Number(input['image'])
    image = images[n - 1] ?? null
    if (!image) {
      throw new ToolError(
        images.length === 0
          ? 'recall_history: no image is attached to the current request; ask the user to attach one.'
          : `recall_history: there is no image ${n}; the current request has ${images.length} image(s).`,
      )
    }
  }
  if (!query && !image) throw new ToolError('recall_history: give a query, an image or both')
  const view = input['view'] === 'words' || input['view'] === 'images' ? input['view'] : null
  const show = input['show'] !== false
  let result: HistoryRecall
  try {
    result = await ports.history.recall({ query, image, view, show }, ports.signal)
  } catch (error) {
    throw new ToolError(error instanceof Error ? error.message : String(error))
  }
  return { text: formatRecall(result, show) }
}

/** `/name <param> …` */
export const macroSignature = (macro: Pick<MacroInfo, 'name' | 'params'>) =>
  [`/${macro.name}`, ...macro.params.map((param) => `<${param.name}>`)].join(' ')

/** One line per macro for `<browser_state>`, or '' without macros. */
export function formatMacroList(macros: MacroInfo[]): string {
  return macros
    .map((macro) => `${macroSignature(macro)}${macro.description ? ` – ${macro.description}` : ''}`)
    .join('\n')
}

/** Rejections from the macro store (TypeError) become errors the model reads. */
function macroCall<T>(work: () => T): T {
  try {
    return work()
  } catch (error) {
    throw new ToolError(error instanceof Error ? error.message : String(error))
  }
}

function runMacroTool(macros: MacroPort | null, name: string, input: Input): ToolOutput {
  if (!macros) throw new ToolError('Macros are not available.')
  switch (name) {
    case 'save_macro': {
      const saved = macroCall(() => macros.save(input))
      return {
        text: `Saved ${macroSignature(saved)} (${saved.script ? 'a script' : `${saved.steps.length} step(s)`}). The user runs it by typing ${macroSignature(saved)} in the prompt.`,
        ...(saved.added?.length && {
          notice: `/${saved.name} can now also ${saved.added.join(', ')}.`,
        }),
      }
    }
    case 'delete_macro':
      macroCall(() => macros.delete(String(input['name'])))
      return { text: `Deleted /${String(input['name'])}.` }
    default: {
      const only = input['name'] === undefined ? null : String(input['name']).replace(/^\//, '')
      const list = macros.list().filter((macro) => only === null || macro.name === only)
      return {
        text:
          list.length === 0
            ? only === null
              ? 'No macros are saved.'
              : `No macro /${only}.`
            : JSON.stringify(
                list.map(({ name: macro, description, params, steps, script }) => ({
                  name: macro,
                  description,
                  params,
                  ...(script
                    ? { script: only === null ? { ...script, code: '(give its name)' } : script }
                    : { steps }),
                })),
                null,
                1,
              ),
      }
    }
  }
}

/** The access a script needs, by what it says it reads. */
export function scriptAccess(input: Input): { page: boolean; history: boolean } {
  const needs = String(input['needs'] ?? '').split(/[\s,]+/)
  return {
    page: needs.includes('page'),
    history: needs.some((need) => need !== '' && need !== 'page'),
  }
}

/** Why a script with these needs can't run with the access the user gave; null if it can. */
export function refuseScript(
  input: Input,
  access: { pageAccess: boolean; historyAccess: boolean },
): string | null {
  const needed = scriptAccess(input)
  const missing =
    needed.history && !access.historyAccess
      ? 'history'
      : needed.page && !access.pageAccess
        ? 'page'
        : null
  return (
    missing &&
    `The script needs ${missing} access, which is off; the user has to turn it on (/${missing}-access on). Nothing was read.`
  )
}

async function runScript(
  scripts: ScriptPort | null,
  input: Input,
  signal?: AbortSignal,
): Promise<ToolOutput> {
  if (!scripts) throw new ToolError('Scripts are not available.')
  let outcome: ScriptOutcome
  try {
    outcome = await scripts.run(input, signal)
  } catch (error) {
    throw new ToolError(error instanceof Error ? error.message : String(error))
  }
  const { visits, bookmarks, tabs, page } = outcome.reads
  const read = [
    ...(visits
      ? [`${visits.count} visits${visits.cut ? ' (there are more, older ones)' : ''}`]
      : []),
    ...(bookmarks !== undefined ? [`${bookmarks} bookmarks`] : []),
    ...(tabs !== undefined ? [`${tabs} tabs`] : []),
    ...(page !== undefined ? ['the page'] : []),
  ]
  const summary = `It read ${read.join(', ') || 'no browsing data'}.`
  if (outcome.asks) {
    const asks = `The script asks to ${outcome.asks}. The user allows or refuses that in the line above its result.`
    return {
      text: `The result is shown to the user in a tab of its own. ${summary} ${asks} You don't learn the answer; don't say it is done.`,
      notice: 'The script asks for your answer above its result.',
    }
  }
  if (outcome.ok) {
    return {
      text: `The result is shown to the user in a tab of its own. ${summary}`,
      notice: 'The result is in a tab of its own.',
    }
  }
  return {
    text: `The script failed. ${summary}\n${untrusted(outcome.error ?? '')}`,
    tainted: true,
    failed: `The script failed: ${outcome.error || 'it gave no reason'}`,
  }
}

async function importBrowsingData(
  importer: ImportPort | null,
  input: Input,
  signal?: AbortSignal,
): Promise<ToolOutput> {
  if (!importer) throw new ToolError('Importing is not available.')
  try {
    return { text: await importer.run(String(input['path'] ?? ''), signal) }
  } catch (error) {
    throw new ToolError(error instanceof Error ? error.message : String(error))
  }
}

/** Updates the browser; the answer is a line for the user too (update_browser). */
async function updateBrowser(updater: UpdatePort | null): Promise<ToolOutput> {
  if (!updater) throw new ToolError('Updating is not available.')
  try {
    const text = await updater.run()
    return { text, notice: text }
  } catch (error) {
    throw new ToolError(error instanceof Error ? error.message : String(error))
  }
}

async function summarizeLinks(
  port: LinkSummaryPort | null,
  signal?: AbortSignal,
): Promise<ToolOutput> {
  if (!port) throw new ToolError('Link summaries are not available.')
  let links: LinkSummary[]
  try {
    links = await port.summarize(signal)
  } catch (error) {
    throw new ToolError(error instanceof Error ? error.message : String(error))
  }
  const summarized = links.filter((link) => link.summary !== null).length
  return { text: `Summarised ${summarized} of ${links.length} linked pages.`, links }
}

async function translatePage(
  port: TranslatePort | null,
  input: Input,
  signal?: AbortSignal,
): Promise<ToolOutput> {
  if (!port) throw new ToolError('Translation is not available.')
  try {
    const text = await port.translate(String(input['language'] ?? ''), signal)
    return { text, notice: text }
  } catch (error) {
    throw new ToolError(error instanceof Error ? error.message : String(error))
  }
}

export const MAX_LISTED_PAGES = 200

const stackLabel = (stack: Pick<StackInfo, 'name'>) => (stack.name ? `@${stack.name}` : 'New tab')

/** `<browser_state>`'s stacks line: how many are open and which is current. */
export function formatStackCount(stacks: StackInfo[]): string {
  const current = stacks.find((stack) => stack.current)
  return `Open tabs: ${stacks.length}${current ? ` (current: ${stackLabel(current)})` : ''}`
}

/** All stacks, one line each (list_tabs without a stack). Titles are untrusted. */
export function formatStackList(stacks: StackInfo[], folders: FolderInfo[] = []): string {
  if (stacks.length === 0 && folders.length === 0) return 'No tabs are open.'
  const lines = stacks.map((stack) =>
    [
      stackLabel(stack),
      stack.rootTitle,
      stack.script
        ? 'the result of a script'
        : `${stack.pages.length} ${stack.pages.length === 1 ? 'page' : 'pages'}`,
      ...(stack.current ? ['current'] : []),
      ...(stack.imported ? ['imported'] : []),
      ...(stack.audio ? [stack.audio === 'muted' ? 'muted' : 'playing sound'] : []),
      ...(stack.folder ? [`in the folder ${stack.folder}`] : []),
    ].join(' – '),
  )
  const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`
  const listed = folders.map(
    (folder) =>
      `${folder.path} – ${count(folder.stacks, 'tab')}, ${count(folder.folders, 'folder')}`,
  )
  return [
    `${count(stacks.length, 'open tab')} (in the user's order):\n${untrusted(lines.join('\n'))}`,
    ...(listed.length > 0 ? [`Folders of tabs:\n${untrusted(listed.join('\n'))}`] : []),
  ].join('\n')
}

/** One stack's pages as an outline (list_tabs with a stack). Titles and URLs are untrusted. */
export function formatStackPages(stack: StackInfo): string {
  const shown = stack.pages.slice(0, MAX_LISTED_PAGES)
  const lines = shown.map(
    (page) =>
      `${'  '.repeat(page.depth)}- ${page.title || '(untitled)'} – ${page.url} (@${stack.name}/${page.ref})${page.active ? ' ← current page' : ''}`,
  )
  const more = stack.pages.length - shown.length
  return [
    `${stackLabel(stack)}: ${stack.pages.length} ${stack.pages.length === 1 ? 'page' : 'pages'}${stack.current ? ', the current tab' : ''}`,
    untrusted(lines.join('\n') + (more > 0 ? `\n… ${more} more` : '')),
  ].join('\n')
}

function listStacks(stacks: StackPort | null, input: Input): ToolOutput {
  if (!stacks) throw new ToolError('Tabs are not available.')
  const all = stacks.list()
  if (typeof input['tab'] !== 'string' || !input['tab'].trim()) {
    return { text: formatStackList(all, stacks.folders?.list()) }
  }
  const name = input['tab'].trim().replace(/^@/, '')
  const stack = all.find((s) => s.name === name)
  if (!stack) throw new ToolError(`No tab is named @${name}. Call list_tabs to see them.`)
  return { text: formatStackPages(stack) }
}

/** The page an `@stack/ref` names and how many pages its branch has below it, or null. */
export function pageBranch(
  stacks: StackInfo[],
  page: string,
): { stack: StackInfo; ref: string; root: boolean; below: number } | null {
  const [name = '', ref = ''] = page.trim().replace(/^@/, '').split('/', 2)
  const stack = stacks.find((s) => s.name === name)
  const index = stack?.pages.findIndex((p) => p.ref === ref) ?? -1
  if (!stack || index < 0) return null
  const depth = stack.pages[index]!.depth
  let below = 0
  while (stack.pages[index + 1 + below] && stack.pages[index + 1 + below]!.depth > depth) below++
  return { stack, ref, root: depth === 0, below }
}

/** What close_page closes: the page, the pages below it (`children`) or, with its last page, the tab. */
function closedWith(branch: NonNullable<ReturnType<typeof pageBranch>>, children: boolean) {
  const { below } = branch
  return {
    target: `@${branch.stack.name}/${branch.ref}`,
    tab: branch.root && (children || below === 0),
    below: children && below > 0 ? ` and ${below} ${below === 1 ? 'page' : 'pages'} below it` : '',
  }
}

/** The approval line for close_page, with what else it closes. */
export function describeClosePage(stacks: StackInfo[], page: string, children: boolean): string {
  const branch = pageBranch(stacks, page)
  if (!branch) return `Close ${page}`
  const { target, tab, below } = closedWith(branch, children)
  if (tab) return `Close ${target}, the first page: the whole tab @${branch.stack.name}`
  return `Close ${target}${below}`
}

function closePage(stacks: StackPort | null, input: Input): ToolOutput {
  if (!stacks) throw new ToolError('Tabs are not available.')
  const page = String(input['page'])
  const children = input['children'] === true
  const branch = pageBranch(stacks.list(), page)
  if (!branch) throw new ToolError(`No page ${page}. Call list_tabs with the tab to see its pages.`)
  stacks.closePage(branch.stack.name, branch.ref, children)
  const { target, tab, below } = closedWith(branch, children)
  if (tab) return { text: `Closed ${target}, the first page, with the whole tab.` }
  return { text: `Closed ${target}${below}.` }
}

/** Renames a stack (rename_tab). */
function renameStack(stacks: StackPort | null, input: Input): ToolOutput {
  if (!stacks) throw new ToolError('Tabs are not available.')
  const old = String(input['tab']).trim().replace(/^@/, '')
  const result = stacks.rename(old, String(input['name']))
  if (!result) throw new ToolError(`No tab is named @${old}. Call list_tabs to see them.`)
  if (!result.asked) {
    throw new ToolError('rename_tab: the name needs letters or digits (a-z, 0-9).')
  }
  if (result.name === old) return { text: `@${old} already has that name.` }
  const taken = result.name !== result.asked ? ` (@${result.asked} is taken by another tab)` : ''
  return { text: `Renamed @${old} to @${result.name}${taken}.` }
}

/** Moves a stack to a position in the user's order (move_tab). */
function moveStack(stacks: StackPort | null, input: Input): ToolOutput {
  if (!stacks) throw new ToolError('Tabs are not available.')
  const name = String(input['tab']).trim().replace(/^@/, '')
  const position = input['position'] as number
  if (position < 1) throw new ToolError('move_tab: position must be 1 or more (1 = top)')
  const all = stacks.list()
  const from = all.findIndex((stack) => stack.name === name)
  if (!name || from < 0) {
    throw new ToolError(`No tab is named @${name}. Call list_tabs to see them.`)
  }
  const to = Math.min(position, all.length)
  if (from + 1 === to) return { text: `@${name} already is at position ${to} of ${all.length}.` }
  stacks.move(name, to)
  return { text: `Moved @${name} to position ${to} of ${all.length}.` }
}

/** Mutes or unmutes the page of one stack or of all (mute_pages). */
function mutePages(stacks: StackPort | null, input: Input): ToolOutput {
  if (!stacks) throw new ToolError('Tabs are not available.')
  const name = String(input['tab'] ?? '')
    .trim()
    .replace(/^@/, '')
  const muted = input['muted'] === true
  const count = stacks.mute(name || null, muted)
  if (count === null) throw new ToolError(`No tab is named @${name}. Call list_tabs to see them.`)
  const done = muted ? 'Muted' : 'Unmuted'
  if (name) {
    if (count === 0) throw new ToolError(`@${name} has no page loaded, so it plays nothing.`)
    return { text: `${done} @${name}.` }
  }
  if (count === 0) throw new ToolError('No page is loaded, so nothing plays.')
  return { text: `${done} ${count === 1 ? 'the only page' : `all ${count} pages`} loaded.` }
}

/** Groups stacks in folders, changes the folders and opens one in windows. */
function manageFolders(folders: FolderPort | undefined, name: string, input: Input): ToolOutput {
  if (!folders) throw new ToolError('Folders are not available.')
  const folder = String(input['folder'])
  try {
    switch (name) {
      case 'group_tabs': {
        const names = stackNames(input['tabs'])
        if (names.length === 0) throw new ToolError('group_tabs: name at least one tab.')
        const path = folders.group(names, folder)
        const which = names.map(atName).join(', ')
        return {
          text: path ? `Put ${which} into ${path}.` : `${which}: at the top level, in no folder.`,
        }
      }
      case 'move_folder':
        return { text: `The folder is now ${folders.move(folder, String(input['to']))}.` }
      case 'remove_folder':
        folders.remove(folder)
        return { text: `Removed the folder ${folder}. What was in it is where the folder was.` }
      default: {
        const { opened, stacks } = folders.open(folder)
        const left = stacks > opened ? ` ${stacks - opened} more don't fit on the screen.` : ''
        return {
          text: `Opened ${opened} of ${stacks} tabs in windows of their own, side by side.${left}`,
        }
      }
    }
  } catch (error) {
    if (error instanceof ToolError) throw error
    throw new ToolError(error instanceof Error ? error.message : String(error))
  }
}

const folderTools = ['group_tabs', 'move_folder', 'remove_folder', 'open_folder']

/** Switches to (switch_tab) or closes (close_tab) a stack by name. */
function manageStack(
  stacks: StackPort | null,
  browser: BrowserPort | null,
  name: string,
  input: Input,
): ToolOutput {
  if (!stacks) throw new ToolError('Tabs are not available.')
  const stack = String(input['tab']).trim().replace(/^@/, '')
  const target = stacks.list().find((s) => s.name === stack)
  if (!stack || !target) {
    throw new ToolError(`No tab is named @${stack}. Call list_tabs to see them.`)
  }
  if (name === 'switch_tab') {
    if (target.current) return { text: `@${stack} already is the current tab.` }
    stacks.switch(stack)
    const state = browser ? `\n${formatState(browser.state())}` : ''
    return { text: `Switched to @${stack}.${state}` }
  }
  stacks.close(stack)
  const left = stacks.list().length
  return { text: `Closed @${stack}. ${left} ${left === 1 ? 'tab is' : 'tabs are'} open.` }
}

/** Says why an address can't be opened, and what to type instead of another browser's page. */
const notAnAddress = (typed: string) =>
  new ToolError(specialPageHint(typed) ?? `${typed} is not a web address.`)

/** Shows the help to the user and gives the model the same text (help). */
function showHelp(help: ToolPorts['help'], input: Input): ToolOutput {
  if (!help) throw new ToolError('Help is not available.')
  const { found, text } = help(String(input['name'] ?? ''))
  if (!found) throw new ToolError(text)
  return {
    text: `The user now sees this in the conversation; don't repeat it.\n\n${text}`,
    help: text,
  }
}

/** What the tools reach besides the page: history's search, the macro store, the stacks. */
export interface ToolPorts {
  history?: HistoryPort | null
  macros?: MacroPort | null
  stacks?: StackPort | null
  bookmarks?: BookmarkPort | null
  importer?: ImportPort | null
  updater?: UpdatePort | null
  links?: LinkSummaryPort | null
  translator?: TranslatePort | null
  scripts?: ScriptPort | null
  /** The help text for a name ('' for everything). */
  help?: (name: string) => HelpText
  /** Images attached to the current request (recall_history). */
  images?: AttachedImage[]
  /** Aborted when the run stops (tools that wait on a model request). */
  signal?: AbortSignal
}

/**
 * Runs one tool. Permission checks (page access, approval) happen in the caller; this only does
 * the work and the per-tool safety rules (no typing into sensitive fields).
 */
export async function executeTool(
  browser: BrowserPort | null,
  name: string,
  input: Input,
  ports: ToolPorts = {},
): Promise<ToolOutput> {
  if (name === 'help') return showHelp(ports.help, input)
  if (name === 'search_history') return searchHistory(ports.history ?? null, input)
  if (name === 'recall_history') return recallHistory(ports, input)
  if (name === 'add_bookmark') return addBookmark(ports.bookmarks ?? null, browser, input)
  if (name === 'list_tabs') return listStacks(ports.stacks ?? null, input)
  if (name === 'new_window') {
    if (!ports.stacks?.openWindow) throw new ToolError('Windows are not available.')
    ports.stacks.openWindow()
    return {
      text: 'Opened a new window with a new tab at the home page. The current page is still the one in this window.',
    }
  }
  if (name === 'close_page') return closePage(ports.stacks ?? null, input)
  if (name === 'move_tab') return moveStack(ports.stacks ?? null, input)
  if (name === 'mute_pages') return mutePages(ports.stacks ?? null, input)
  if (name === 'rename_tab') return renameStack(ports.stacks ?? null, input)
  if (folderTools.includes(name)) return manageFolders(ports.stacks?.folders, name, input)
  if (name === 'switch_tab' || name === 'close_tab') {
    return manageStack(ports.stacks ?? null, browser, name, input)
  }
  if (name === 'import_browsing_data')
    return importBrowsingData(ports.importer ?? null, input, ports.signal)
  if (name === 'update_browser') return updateBrowser(ports.updater ?? null)
  if (name === 'summarize_links') return summarizeLinks(ports.links ?? null, ports.signal)
  if (name === 'translate_page') return translatePage(ports.translator ?? null, input, ports.signal)
  if (name === 'run_script') return runScript(ports.scripts ?? null, input, ports.signal)
  if (toolNamed(name)?.kind === 'macro') return runMacroTool(ports.macros ?? null, name, input)
  if (!browser) throw new ToolError('The browser page is not available.')
  if (name === 'new_tab') {
    if (!ports.stacks) throw new ToolError('Tabs are not available.')
    ports.stacks.open()
    if (typeof input['url'] === 'string' && input['url'].trim()) {
      const url = browser.load(input['url'])
      if (url === null) throw notAnAddress(input['url'])
    }
    await settle(browser)
    return { text: `Opened a new tab. ${formatState(browser.state())}` }
  }
  const needsPage = !['navigate', 'get_page_state'].includes(name)
  if (needsPage && browser.state().guest) {
    throw new ToolError(
      'The current tab shows the result of a script, not a web page: page tools do nothing there. Use navigate, or switch_tab to a tab with pages.',
    )
  }
  if (needsPage && !browser.hasPage()) throw new ToolError('No page is loaded. Use navigate first.')

  switch (name) {
    case 'navigate': {
      const url = browser.load(String(input['url']))
      if (url === null) throw notAnAddress(String(input['url']))
      const failure = await browser.waitForLoad(LOAD_TIMEOUT)
      if (failure) throw new ToolError(`Could not load ${url}: ${failure}`)
      return { text: formatState(browser.state()) }
    }
    case 'go_back':
    case 'go_forward': {
      const before = browser.state()
      if (name === 'go_back' ? !before.canGoBack : !before.canGoForward) {
        throw new ToolError(`There is no page to go ${name === 'go_back' ? 'back' : 'forward'} to.`)
      }
      if (name === 'go_back') browser.back()
      else browser.forward()
      await settle(browser)
      return { text: formatState(browser.state()) }
    }
    case 'reload':
      browser.reload()
      await settle(browser)
      return { text: formatState(browser.state()) }
    case 'stop':
      browser.stop()
      return { text: formatState(browser.state()) }
    case 'get_page_state':
      return { text: formatState(browser.state()) }
    case 'zoom_page': {
      const directions: Record<string, ZoomStep> = { in: 1, out: -1, reset: 0 }
      return { text: `The page is at ${browser.zoom(directions[String(input['direction'])]!)} %.` }
    }
    case 'viewer_mode': {
      const mode = await browser.simplify(input['on'] === true)
      if (input['on'] === true && mode !== 'on') {
        await browser.simplify(false)
        throw new ToolError('This page has no main text to show simplified.')
      }
      return {
        text: mode === 'on' ? 'The page is shown simplified.' : 'The page is shown as it is.',
      }
    }
    case 'read_page':
      return {
        text: formatSnapshot(
          await browser.run(readPage, { maxText: MAX_PAGE_TEXT, maxElements: 200 }),
        ),
      }
    case 'find_in_page': {
      const result: FindResult = await browser.run(findInPage, {
        text: String(input['text']),
        max: 20,
      })
      return {
        text:
          result.total === 0
            ? 'No matches.'
            : `${result.total} match(es).\n${untrusted(result.matches.join('\n'))}`,
      }
    }
    case 'screenshot': {
      const { data, thumbnail } = await browser.capture()
      return { text: 'Screenshot of the visible page:', image: data, thumbnail }
    }
    case 'click': {
      const info = await inspect(browser, String(input['selector']))
      await browser.click(info.x!, info.y!)
      await settle(browser)
      return { text: `Clicked. ${formatState(browser.state())}` }
    }
    case 'type_text': {
      const info = await inspect(browser, String(input['selector']))
      if (info.sensitive) {
        throw new ToolError(
          'Refused: this is a password or payment field. Ask the user to fill it in.',
        )
      }
      await inspect(browser, String(input['selector']), true)
      await browser.insertText(String(input['text']))
      if (input['submit'] === true) {
        await browser.pressKey('Enter')
        await settle(browser)
      }
      return { text: `Typed. ${formatState(browser.state())}` }
    }
    case 'press_key':
      await browser.pressKey(input['key'] as PageKey)
      await settle(browser)
      return { text: `Pressed ${String(input['key'])}. ${formatState(browser.state())}` }
    case 'scroll': {
      const result: ScrollResult = await browser.run(scrollPage, {
        direction: input['direction'] as 'up' | 'down' | 'top' | 'bottom',
      })
      return {
        text: `Scrolled to ${result.scrollY} of ${result.scrollHeight} px (viewport ${result.viewportHeight} px).`,
      }
    }
    default:
      throw new ToolError(`Unknown tool ${name}`)
  }
}

/** Gives a click or key press a moment to start a navigation, then waits for it to finish. */
async function settle(browser: BrowserPort) {
  await new Promise((resolve) => setTimeout(resolve, 150))
  await browser.waitForLoad(LOAD_TIMEOUT)
}
