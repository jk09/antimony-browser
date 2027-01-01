import { join } from 'node:path'
import { app, type BrowserWindow, type WebContents } from 'electron'
import type { MainContext } from '../../app/main/features'
import { browserLanguage } from '../../app/main/language'
import { createJsonStore } from '../../app/main/json-store'
import { focusedPageArea, onPageArea, pageAreaOf, type PageAreaView } from '../navigation/main'
import { provideAssistantRunning } from '../passwords/main'
import { channels, type LinkSummary } from './ipc'
import { Agent, type Step } from './main/agent'
import { pageBrowser } from './main/browser'
import {
  checkCli,
  cliCommand,
  cliComplete,
  cliEnv,
  runCliTurn,
  type CliOptions,
} from './main/claude-cli'
import type { ContentBlock } from './main/content'
import {
  refuseScript,
  toolNamed,
  validateInput,
  type BookmarkPort,
  type HistoryPort,
  type ImportPort,
  type UpdatePort,
  type MacroPort,
  type ScriptPort,
  type StackPort,
} from './main/tools'
import type { HelpTopics } from './shared/help'
import { toolSpecs } from './shared/tool-specs'
import { defaultSettings, parseSettings, parseUpdate } from './main/settings'
import { parseDecision, parseHelpName, parseRunInput } from './main/validate'

export type { Step } from './main/agent'
export type { HelpTopics } from './shared/help'
export type {
  AttachedImage,
  HistoryHit,
  BookmarkPort,
  HistoryPort,
  HistoryRecall,
  HistoryRecallRequest,
  ImportPort,
  UpdatePort,
  MacroInfo,
  MacroPort,
  ScriptOutcome,
  ScriptPort,
  StackInfo,
  StackPageInfo,
  StackPort,
} from './main/tools'

/** An assistant per window, each with its own conversation, on the page its window shows. */
const agents = new Map<BrowserWindow, Agent>()
let historySearch: HistoryPort | null = null
let readVisited: ((url: string) => string | null) | null = null
let bookmarkStore: BookmarkPort | null = null
let macroStore: MacroPort | null = null
let accessNow = () => ({ pageAccess: false, historyAccess: false })
let stackPorts: ((window: BrowserWindow) => StackPort) | null = null
let scriptPorts: ((window: BrowserWindow) => ScriptPort) | null = null
let importer: ImportPort | null = null
let updater: UpdatePort | null = null
let summarizeLinks: SummarizeLinks | null = null
let translatePage: TranslatePage | null = null
let helpTopics: () => HelpTopics = () => ({ commands: [], skills: [] })
let completer: ((request: CompletionRequest) => Promise<Completion>) | null = null

/** Summarises the pages `contents` links to, in page order; rejects with a readable error. */
export type SummarizeLinks = (
  contents: WebContents | null,
  signal?: AbortSignal,
) => Promise<LinkSummary[]>

/**
 * Opens a translation of the page `contents` shows (into the browser's language for '', back to
 * the original for 'original'); resolves with a line for the user, rejects with a readable error.
 */
export type TranslatePage = (
  contents: WebContents | null,
  language: string,
  signal?: AbortSignal,
) => Promise<string>

/** A single model request without tools or conversation (history summaries and search). */
export interface CompletionRequest {
  system: string
  text: string
  /** A JPEG image sent before the text, base64. */
  imageJpegBase64?: string
  /** More JPEG images, each after a text block with its label, before the text. */
  images?: { label: string; jpegBase64: string }[]
  signal?: AbortSignal
}

export interface Completion {
  text: string
  /** The model that answered (the one selected in the prompt). */
  model: string
}

/**
 * Asks the model selected in the prompt once, through the Claude Code CLI. Rejects when the CLI is
 * missing or logged out or the request fails. Callers decide what content they may send.
 */
export function complete(request: CompletionRequest): Promise<Completion> {
  if (!completer) return Promise.reject(new Error('The assistant is not available.'))
  return completer(request)
}

const runStartListeners = new Set<(window: BrowserWindow) => void>()

/** Calls `listener` when a window's assistant or a skill there starts to work. Returns an unsubscribe function. */
export function onRunStart(listener: (window: BrowserWindow) => void): () => void {
  runStartListeners.add(listener)
  return () => runStartListeners.delete(listener)
}

/** Lets the assistant search browsing history (search_history); called by the history feature. */
export function provideHistorySearch(port: HistoryPort): void {
  historySearch = port
}

/**
 * Gives the text of a visited page (null: none kept) for pages the user adds to a request; called by
 * the history feature.
 */
export function providePageText(read: (url: string) => string | null): void {
  readVisited = read
}

/** Lets the assistant and /bookmark bookmark pages (add_bookmark); called by the history feature. */
export function provideBookmarks(port: BookmarkPort): void {
  bookmarkStore = port
}

/** The history's bookmarks, for scripts; null before history provides them. */
export function bookmarks(): BookmarkPort | null {
  return bookmarkStore
}

/** Runs recorded steps in a window without the model (skills); rejects while it runs something. */
export function replay(
  window: BrowserWindow,
  label: string,
  steps: Step[],
): Promise<{ ok: boolean; error?: string }> {
  const agent = agents.get(window)
  if (!agent) return Promise.resolve({ ok: false, error: 'The assistant is not available.' })
  return agent.replay(label, steps)
}

/** Lets the assistant save, list and delete macros (save_macro …); called by the skills feature. */
export function provideMacros(port: MacroPort): void {
  macroStore = port
}

/**
 * Lets the assistant open and list stacks (new_tab, list_tabs); called by the stacks feature.
 * Each window's assistant has a port of its own: "current" is the stack its window shows.
 */
export function provideStacks(portOf: (window: BrowserWindow) => StackPort): void {
  stackPorts = portOf
}

/** The tabs as a window's assistant sees and changes them, for scripts; null before stacks. */
export function stacksOf(window: BrowserWindow): StackPort | null {
  return stackPorts?.(window) ?? null
}

/** Lets each window's assistant run scripts in a sealed page (run_script); called by scripts. */
export function provideScripts(portOf: (window: BrowserWindow) => ScriptPort): void {
  scriptPorts = portOf
}

/**
 * Why a script that reads this (`needs` of run_script) may not run with the access the assistant
 * has; null if it may. For running one without the assistant.
 */
export function scriptRefusal(needs: string): string | null {
  const refused = refuseScript({ needs }, accessNow())
  return refused && refused.replace('the user has to turn it on', 'turn it on')
}

/** Lets the assistant and skills import a browsing-data export (import_browsing_data); called by the import feature. */
export function provideImporter(port: ImportPort): void {
  importer = port
}

/** Lets the assistant and /update update the browser (update_browser); called by the update feature. */
export function provideUpdater(port: UpdatePort): void {
  updater = port
}

/** Lets the /link-summaries skill summarise linked pages (summarize_links); called by link-summaries. */
export function provideLinkSummaries(summarize: SummarizeLinks): void {
  summarizeLinks = summarize
}

/** Lets the assistant and /translate translate the page (translate_page); called by translate. */
export function provideTranslator(translate: TranslatePage): void {
  translatePage = translate
}

/** The commands and skills /help and the help tool list; called by the skills feature. */
export function provideHelpTopics(topics: () => HelpTopics): void {
  helpTopics = topics
}

/** True for tools a skill may replay (navigation and page actions, not read-only tools). */
export function isReplayableTool(name: string): boolean {
  return toolNamed(name)?.replayable === true
}

/**
 * Throws a TypeError unless `step` is a replayable tool call whose input fits the tool's schema
 * (string inputs may still hold {{parameter}} placeholders).
 */
export function checkStep(step: Step): void {
  if (!isReplayableTool(step.tool)) throw new TypeError(`${step.tool} can't be a macro step`)
  try {
    validateInput(step.tool, step.input)
  } catch (error) {
    throw new TypeError(error instanceof Error ? error.message : String(error))
  }
}

export function register({ ipc, everyWindow, fileMenu }: MainContext): void {
  const store = createJsonStore(join(app.getPath('userData'), 'agent-settings.json'), {
    parse: parseSettings,
    fallback: defaultSettings,
  })
  app.on('will-quit', () => store.flush())
  accessNow = () => store.get()
  // The user's Claude Code CLI, signed in with its own login. Looked up for every use, so a CLI
  // installed while the browser runs (e.g. from the welcome page) is found; the UI can't change it.
  const cli = (): CliOptions => ({
    command: cliCommand(process.env, app.getPath('home')),
    cwd: join(app.getPath('userData'), 'claude-cli'),
    env: cliEnv(process.env),
  })

  completer = async ({ system, text, imageJpegBase64, images = [], signal }) => {
    const { model } = store.get()
    const jpeg = (data: string) =>
      ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } }) as const
    const content: ContentBlock[] = [
      ...(imageJpegBase64 ? [jpeg(imageJpegBase64)] : []),
      ...images.flatMap((image) => [
        { type: 'text', text: image.label } as const,
        jpeg(image.jpegBase64),
      ]),
      { type: 'text', text },
    ]
    const answer = await cliComplete(cli(), { model, system, content, ...(signal && { signal }) })
    return { text: answer, model }
  }

  /** Gives a window its assistant. */
  const serve = ({ window, ipc: own, page }: PageAreaView) => {
    let working = false
    const agent = new Agent({
      runCli: (turn) => runCliTurn(cli(), turn),
      browser: () => pageBrowser(page),
      history: () => historySearch,
      pageText: (url) => readVisited?.(url) ?? null,
      bookmarks: () => bookmarkStore,
      macros: () => macroStore,
      stacks: () => stacksOf(window),
      scripts: () => scriptPorts?.(window) ?? null,
      importer: () => importer,
      updater: () => updater,
      links: () =>
        summarizeLinks && {
          summarize: (signal) => summarizeLinks!(page.contents(), signal),
        },
      translator: () =>
        translatePage && {
          translate: (language, signal) => translatePage!(page.contents(), language, signal),
        },
      helpTopics: () => helpTopics(),
      language: browserLanguage,
      settings: () => store.get(),
      onState: (state) => {
        const started = state.status !== 'idle' && !working
        working = state.status !== 'idle'
        if (started) for (const listener of runStartListeners) listener(window)
        own.send(channels.stateChanged, state)
      },
      onDebug: (event, label) => own.send(channels.debugLogChanged, { event, label }),
    })
    agents.set(window, agent)
    // The conversation goes with its window; nobody could approve or stop what still runs.
    window.once('closed', () => {
      agents.delete(window)
      agent.stop()
    })

    own.handle(channels.run, (value) => {
      const input = parseRunInput(value)
      if (agent.state().status !== 'idle') throw new Error('Stop the current run first')
      void agent.run(input)
    })
    own.handle(channels.stop, () => agent.stop())
    own.handle(channels.approve, (value) => agent.approve(parseDecision(value)))
    own.handle(channels.newConversation, () => agent.newConversation())
    own.handle(channels.state, () => agent.state())
    own.handle(channels.help, (value) => agent.showHelp(parseHelpName(value)))
    own.handle(channels.debugLog, () => agent.debugLog())
    own.handle(channels.toggleDebug, () => own.send(channels.debugToggled, null))
  }
  agents.clear()
  onPageArea(serve)
  provideAssistantRunning((contents) => {
    const area = pageAreaOf(contents)
    const agent = area && agents.get(area.window)
    return agent ? agent.state().status !== 'idle' : false
  })

  // Every window's assistant has the same settings.
  everyWindow.handle(channels.settings, () => store.get())
  everyWindow.handle(channels.updateSettings, (value) => {
    store.set({ ...store.get(), ...parseUpdate(value) })
    const updated = store.get()
    everyWindow.send(channels.settingsChanged, updated)
    return updated
  })
  ipc.handle(channels.checkCli, () => checkCli(cli(), store.get().model))
  everyWindow.handle(channels.toolNames, () =>
    toolSpecs.filter((tool) => !tool.skillOnly).map((tool) => tool.name),
  )

  fileMenu.push({
    id: 'toggle-debugger',
    label: 'Toggle Assistant Debugger',
    accelerator: 'CmdOrCtrl+Shift+D',
    click: () => focusedPageArea()?.ipc.send(channels.debugToggled, null),
  })
}
