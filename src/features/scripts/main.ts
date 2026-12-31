import { protocol, type BrowserWindow } from 'electron'
import type { MainContext } from '../../app/main/features'
import { provideScripts, stacksOf, type ScriptOutcome } from '../agent/main'
import { getHistoryReader } from '../history/main'
import { getTabs, onPageArea, pageAreaOf, type PageAreaView } from '../navigation/main'
import { getScriptTabs } from '../stacks/main'
import { channels, type ScriptProblem, type ScriptState } from './ipc'
import { DataDesk, readShownPage } from './main/data'
import { ScriptRun } from './main/run'
import { SCRIPT_SCHEME } from './main/seal'
import { parseDefinition, type ScriptDefinition } from './shared/definition'
import type { PageText } from './shared/page-text'
import { parseColors, themeColors, type ThemeColors } from './shared/document'

/** Each has a process of its own. */
export const MAX_OPEN = 10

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
    const { run, start: begin } = await ScriptRun.prepare({
      definition,
      desk: new DataDesk(needs, sources, Date.now()),
      colors: await currentColors(window),
      open: (url) => getScriptTabs()?.open(url),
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
    result.tab = tabs.show(guest, into?.tab)
    publish()
    begin()
    await run.first
    return result
  }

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
      const { reads } = run.state()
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
