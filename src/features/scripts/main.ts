import { writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { app, dialog, protocol, type BrowserWindow } from 'electron'
import type { MainContext } from '../../app/main/features'
import {
  bookmarks,
  provideScripts,
  scriptRefusal,
  stacksOf,
  type ScriptOutcome,
} from '../agent/main'
import { getHistoryReader } from '../history/main'
import { getTabs, onPageArea, pageAreaOf, type PageAreaView } from '../navigation/main'
import type { SavedRun } from '../stacks/ipc'
import { getScriptTabs, provideScriptWaker } from '../stacks/main'
import { channels, type ScriptProblem, type ScriptState } from './ipc'
import { planChanges } from './main/changes'
import { DataDesk, readShownPage } from './main/data'
import { ScriptRun } from './main/run'
import { SCRIPT_SCHEME } from './main/seal'
import { parseDefinition, type ScriptDefinition } from './shared/definition'
import type { PageText } from './shared/page-text'
import type { FileToSave } from './shared/save-file'
import { parseColors, themeColors, type ThemeColors } from './shared/document'

export {
  addedNeeds,
  describeChanges,
  describeNeeds,
  parseChangeKinds,
  parseDefinition as parseScript,
  parseNeeds,
} from './shared/definition'

/** Each has a process of its own. */
export const MAX_OPEN = 10

/** A script as the macro store has it: `needs` in the words the assistant used. */
export interface SavedScript {
  title: string
  code: string
  needs: string
  changes?: string
}

/** The scripts saved as macros, provided by the skills feature. */
export interface SavedScripts {
  /** Null if there is no macro of that name, or it isn't a script. */
  get(name: string): SavedScript | null
  /** The macros that are scripts. */
  names(): string[]
}

let savedScripts: SavedScripts = { get: () => null, names: () => [] }
let onSaved = () => {}

/** Tells which scripts are macros, whose results come back after a restart. */
export function provideSavedScripts(scripts: SavedScripts): void {
  savedScripts = scripts
}

/** The macros changed: a result that is open may be one of them now, or no more. */
export function savedScriptsChanged(): void {
  onSaved()
}

/** The macro a run comes from. One that read a page has none: that page is gone after a restart. */
function savedRun({ title, code, needs, params }: ScriptDefinition): SavedRun | undefined {
  if (needs.page) return undefined
  const name = savedScripts.names().find((candidate) => {
    const script = savedScripts.get(candidate)
    return script?.title === title && script.code === code
  })
  return name === undefined ? undefined : { name, params: { ...params } }
}

/** To be called once, before the app is ready: the address the sealed pages have. */
export function registerScriptScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCRIPT_SCHEME, privileges: { standard: true, secure: true } },
  ])
}

/** A tab with a script's result; its run is replaced when it runs again. */
interface Result {
  /** The tab's id in stacks. */
  tab: string
  run: ScriptRun
  /** The web page it read, for the next run: that page isn't shown any more then. */
  page: PageText | null
  /** The macro it comes from. */
  saved?: SavedRun | undefined
}

/** What went wrong, for the assistant. */
function describe(problem: ScriptProblem | null): string {
  switch (problem?.kind) {
    case 'error':
      return problem.message
    case 'slow':
      return 'The script did not finish within 30 seconds and was ended.'
    case 'stuck':
      return 'The script stopped reacting (an endless loop?) and was ended.'
    case 'memory':
      return 'The script used too much memory and was ended.'
    case 'crashed':
      return 'The page of the script crashed.'
    default:
      return 'The tab of the script was closed.'
  }
}

/** Where the user wants a script's file; false if they don't. */
async function saveFile(window: BrowserWindow, file: FileToSave): Promise<boolean> {
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    title: 'Save the file a script made',
    defaultPath: join(app.getPath('downloads'), file.name),
    filters: [{ name: file.extension.toUpperCase(), extensions: [file.extension] }],
  })
  if (canceled || !filePath) return false
  // Its content is only checked for this kind of file. The dialog hasn't asked about replacing one
  // with the longer name.
  const fits = extname(filePath).toLowerCase() === `.${file.extension}`
  const path = fits ? filePath : `${filePath}.${file.extension}`
  try {
    await writeFile(path, file.bytes, { flag: fits ? 'w' : 'wx' })
    return true
  } catch (error) {
    console.warn('Could not save the file of a script', error)
    dialog.showErrorBox('The file was not saved', error instanceof Error ? error.message : '')
    return false
  }
}

/** The colours the chrome UI has now, for the result to fit in. */
async function currentColors(window: BrowserWindow): Promise<ThemeColors> {
  try {
    return parseColors(
      await window.webContents.executeJavaScript(
        `(() => { const style = getComputedStyle(document.documentElement); return Object.fromEntries(${JSON.stringify(themeColors)}.map((name) => [name, style.getPropertyValue('--' + name).trim()])) })()`,
      ),
    )
  } catch (error) {
    console.warn('Could not read the colours of the theme', error)
    return {}
  }
}

export function register({ window }: MainContext): void {
  const results = new Set<Result>()
  const areas = new Set<PageAreaView>()

  const shownIn = (area: PageAreaView) => {
    const contents = area.guest()
    return contents && [...results].find(({ run }) => run.view.webContents === contents)
  }
  const stateOf = (area: PageAreaView): ScriptState | null => shownIn(area)?.run.state() ?? null
  const publish = () => {
    for (const area of areas) area.ipc.send(channels.stateChanged, stateOf(area))
  }

  /**
   * Runs a script and shows its result in a tab: the one of `into`, else a new one. Resolves when it
   * has finished its first drawing or failed.
   */
  const start = async (
    from: BrowserWindow,
    definition: ScriptDefinition,
    into?: Result,
    /** The tab of an earlier result, after a restart. */
    asleep?: string,
  ): Promise<Result> => {
    const { needs } = definition
    if (!into && results.size >= MAX_OPEN) {
      throw new TypeError(
        `${MAX_OPEN} tabs with results of scripts are open; close one of them first.`,
      )
    }
    const area = pageAreaOf(from.webContents)
    const shown = area?.contents() ?? null
    const kept = shown ? null : (into?.page ?? null)
    const page = needs.page ? (kept ?? (await readShownPage(shown))) : null
    const sources = { history: getHistoryReader, tabs: () => stacksOf(from), page }
    const desk = new DataDesk(needs, sources, Date.now())
    const { run, start: begin } = await ScriptRun.prepare({
      definition,
      desk,
      colors: await currentColors(window),
      open: (url) => getScriptTabs()?.open(url),
      plan: (changes) =>
        planChanges(changes, {
          tabs: stacksOf(from),
          bookmarks: bookmarks(),
          open: (url) => getScriptTabs()?.open(url, changes.length > 1),
          knows: (url) => desk.knows(url),
        }),
      save: (file) => saveFile(window, file),
      onChange: (changed) => {
        if (changed.ended) getTabs()?.endGuest(changed.view.webContents)
        publish()
      },
    })
    const tabs = getScriptTabs()
    if (!tabs || window.isDestroyed()) throw new TypeError('Tabs are not available.')
    const guest = {
      view: run.view,
      title: definition.title,
      reload: () => void runAgain(result).catch((error: unknown) => console.error(error)),
    }
    // Known before the tab is shown, so the line above it has something to say.
    const result: Result = into ?? { tab: '', run, page }
    result.run = run
    result.page = page
    results.add(result)
    run.view.webContents.once('destroyed', () => {
      // Not when only its run was replaced.
      if (result.run === run) results.delete(result)
    })
    result.saved = savedRun(definition)
    result.tab = tabs.show(guest, into?.tab ?? asleep, result.saved)
    publish()
    begin()
    await run.first
    return result
  }

  onSaved = () => {
    for (const result of results) {
      const known = result.saved && savedScripts.get(result.saved.name)
      // The result of a script that was changed since still comes from that macro.
      const saved = known ? result.saved : savedRun(result.run.options.definition)
      if (saved === result.saved) continue
      result.saved = saved
      getScriptTabs()?.setSaved(result.tab, saved ?? null)
    }
  }

  // The user switched to the tab of a saved script for the first time since the start.
  const waking = new Set<string>()
  const wake = async (tab: string, title: string, { name, params }: SavedRun) => {
    if (waking.has(tab)) return
    waking.add(tab)
    try {
      const script = savedScripts.get(name)
      const refused = script ? scriptRefusal(script.needs) : `The macro /${name} was deleted.`
      if (refused !== null) throw new TypeError(refused)
      await start(window, parseDefinition({ ...script, args: params }), undefined, tab)
    } catch (error) {
      if (!(error instanceof TypeError)) console.error('Could not run a saved script', error)
      if (window.isDestroyed()) return
      await dialog.showMessageBox(window, {
        type: 'info',
        message: `“${title}” can’t be shown again`,
        detail: error instanceof TypeError ? error.message : 'The script could not be run.',
        buttons: ['OK'],
      })
    } finally {
      waking.delete(tab)
    }
  }
  provideScriptWaker((tab, title, saved) => {
    wake(tab, title, saved).catch((error: unknown) => console.error(error))
  })

  const starting = new Set<Result>()
  const runAgain = async (result: Result) => {
    if (starting.has(result)) return
    starting.add(result)
    try {
      await start(window, result.run.options.definition, result)
    } finally {
      starting.delete(result)
    }
  }

  provideScripts((from) => ({
    async run(input, signal): Promise<ScriptOutcome> {
      const definition = parseDefinition(input)
      // Asked for again, with a correction say: it takes the place of the one before.
      const earlier = [...results].find(
        ({ run }) => run.options.definition.title === definition.title,
      )
      let stop: (() => void) | undefined
      const started = start(from, definition, earlier)
      const stopped = new Promise<null>((resolve) => {
        stop = () => resolve(null)
        signal?.addEventListener('abort', stop, { once: true })
      })
      const result = await Promise.race([started, stopped])
      if (stop) signal?.removeEventListener('abort', stop)
      if (!result) {
        started.catch(() => {})
        const running = [...results].find(({ run }) => run.options.definition === definition)
        if (running) getScriptTabs()?.close(running.tab)
        throw new TypeError('Stopped.')
      }
      const { run, tab } = result
      const { reads, question } = run.state()
      if (question) return { ok: true, reads, asks: question.summary }
      if (run.status === 'done') return { ok: true, reads }
      // The assistant says what went wrong; an empty tab wouldn't help.
      if (!earlier) getScriptTabs()?.close(tab)
      return { ok: false, reads, error: describe(run.problem) }
    },
  }))

  onPageArea((area) => {
    areas.add(area)
    area.window.once('closed', () => areas.delete(area))
    area.ipc.handle(channels.state, () => stateOf(area))
    const shown = (channel: string) => {
      const result = shownIn(area)
      if (!result) throw new TypeError(`${channel}: no result of a script is shown`)
      return result
    }
    area.ipc.handle(channels.code, () => shown(channels.code).run.options.definition.code)
    area.ipc.handle(channels.runAgain, () => runAgain(shown(channels.runAgain)))
    area.ipc.handle(channels.answer, (id, allow) => {
      if (typeof id !== 'number' || typeof allow !== 'boolean') {
        throw new TypeError(`${channels.answer} expects (id: number, allow: boolean)`)
      }
      shown(channels.answer).run.answer(id, allow)
    })
    let last = 'null'
    // Also called while a page loads and for each new title.
    area.onPageChanged(() => {
      const state = stateOf(area)
      const key = JSON.stringify(state)
      if (key === last) return
      last = key
      area.ipc.send(channels.stateChanged, state)
    })
  })
}
