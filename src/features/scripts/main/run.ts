import { app, type WebContentsView } from 'electron'
import type { ScriptProblem, ScriptState } from '../ipc'
import type { ScriptDefinition } from '../shared/definition'
import { scriptDocument, type ThemeColors } from '../shared/document'
import { errorText, parseAddress, parseRequests, type Request } from '../shared/requests'
import type { DataDesk } from './data'
import { sealedPage } from './seal'

/** The script has to finish its first drawing in this time… */
export const FIRST_DRAWING_S = 30
/** …and its page has to react within this. */
export const ANSWER_S = 5
const MAX_MEMORY_KB = 1024 * 1024
/** A page opens without a question only this soon after a click or key press in the result. */
const INPUT_MS = 1000

export interface RunOptions {
  definition: ScriptDefinition
  desk: DataDesk
  colors: ThemeColors
  /** Opens a page the user clicked. */
  open(url: string): void
  onChange(run: ScriptRun): void
}

/**
 * One run of a script in a sealed page. The page can't call main: main fetches the script's requests
 * with `executeJavaScript` and answers the same way. It is ended when it hangs or takes too much.
 */
export class ScriptRun {
  status: ScriptState['status'] = 'running'
  problem: ScriptProblem | null = null
  /** The page's process is gone. */
  ended = false
  /** Resolves when the script has finished its first drawing or failed. */
  readonly first: Promise<void>
  private finish!: () => void
  private lastInput = 0
  private watch: ReturnType<typeof setInterval> | null = null

  private constructor(
    readonly view: WebContentsView,
    readonly options: RunOptions,
  ) {
    this.first = new Promise((resolve) => (this.finish = resolve))
  }

  /** Makes the page; it does nothing before `start`, so it can be shown first and measure itself. */
  static async prepare(options: RunOptions): Promise<{ run: ScriptRun; start: () => void }> {
    const { code, params } = options.definition
    const html = scriptDocument({ code, params, colors: options.colors })
    const { view, load } = await sealedPage(html, (url) => run.follow(url))
    const run = new ScriptRun(view, options)
    const contents = view.webContents
    contents.on('input-event', (_event, input) => {
      if (['mouseDown', 'rawKeyDown', 'keyDown', 'gestureTap'].includes(input.type)) {
        run.lastInput = Date.now()
      }
    })
    contents.on('render-process-gone', (_event, { reason }) => {
      if (!run.ended) run.gone({ kind: reason === 'oom' ? 'memory' : 'crashed' })
    })
    contents.once('destroyed', () => run.gone(null))
    return {
      run,
      start: () => {
        load().then(
          () => void run.serve(),
          (error: unknown) => {
            if (run.ended) return
            console.error('Could not load the page of a script', error)
            run.gone({ kind: 'crashed' })
          },
        )
        run.guard()
      },
    }
  }

  state(): ScriptState {
    return {
      title: this.options.definition.title,
      status: this.status,
      reads: { ...this.options.desk.reads },
      problem: this.problem,
      ended: this.ended,
    }
  }

  /** Ends the page's process, also one in an endless loop. */
  end(problem: ScriptProblem): void {
    if (this.ended) return
    this.gone(problem)
    this.view.webContents.forcefullyCrashRenderer()
  }

  private gone(problem: ScriptProblem | null): void {
    if (this.watch) clearInterval(this.watch)
    this.watch = null
    if (this.ended) return
    this.ended = true
    this.status = 'failed'
    this.problem = problem
    this.finish()
    if (problem) this.options.onChange(this)
  }

  private settle(status: 'done' | 'failed', problem: ScriptProblem | null = null): void {
    if (this.ended) return
    if (this.status === 'running') this.status = status
    if (problem) this.problem = problem
    this.finish()
    this.options.onChange(this)
  }

  /** Answers the script's requests until its page is gone. */
  private async serve(): Promise<void> {
    const { webContents } = this.view
    try {
      while (!this.ended) {
        // Whatever comes back was made by the script: untrusted.
        const requests = parseRequests(await webContents.executeJavaScript('__antimony.next()'))
        for (const request of requests) await this.reply(request)
      }
    } catch (error) {
      if (this.ended) return
      const message = errorText(error instanceof Error ? error.message : null)
      this.end({ kind: 'error', message })
    }
  }

  private async reply(request: Request): Promise<void> {
    let value: unknown = null
    let refusal: string | null = null
    try {
      value = this.handle(request) ?? null
    } catch (error) {
      // Only our own words reach the script.
      refusal = error instanceof TypeError ? error.message : 'The browser could not do that.'
      if (!(error instanceof TypeError)) console.error(`Script request ${request.name}`, error)
    }
    if (this.ended) return
    await this.view.webContents.executeJavaScript(
      `__antimony.reply(${request.id}, ${JSON.stringify(value)}, ${JSON.stringify(refusal)})`,
    )
  }

  private handle(request: Request): unknown {
    switch (request.name) {
      case 'done':
        return this.settle('done')
      case 'failed':
        return this.settle('failed', {
          kind: 'error',
          message: errorText(request.args['message']),
        })
      case 'tabs.open':
        return this.open(parseAddress(request.args['url']))
      case 'history.visits': {
        const visits = this.options.desk.answer(request)
        this.options.onChange(this)
        return visits
      }
      case 'bookmarks.list':
      case 'tabs.list':
      case 'page.read': {
        const data = this.options.desk.answer(request)
        this.options.onChange(this)
        return data
      }
      default:
        throw new TypeError(`There is no function ${request.name.slice(0, 40)}.`)
    }
  }

  /** A link in the result was clicked, or the script tried to go somewhere. */
  private follow(url: string): void {
    try {
      this.open(parseAddress(url))
    } catch (error) {
      console.warn('A script could not open a page:', error instanceof Error ? error.message : '')
    }
  }

  /**
   * Opens a page only if its address is one the run was given and the user just clicked: otherwise an
   * address made by the script could carry what it read to a stranger. One page per click.
   */
  private open(url: string): void {
    if (!this.options.desk.knows(url)) {
      throw new TypeError('Only addresses the browser gave the script can be opened.')
    }
    if (Date.now() - this.lastInput > INPUT_MS) {
      throw new TypeError('A page can be opened only right after a click or key press.')
    }
    this.lastInput = 0
    this.options.open(url)
  }

  /** Looks every second whether the page still reacts and how much memory it has. */
  private guard(): void {
    const { webContents } = this.view
    let seconds = 0
    let silent = 0
    let asked = false
    this.watch = setInterval(() => {
      if (this.ended || webContents.isDestroyed()) return
      seconds++
      silent++
      if (this.status === 'running' && seconds > FIRST_DRAWING_S) return this.end({ kind: 'slow' })
      if (silent > ANSWER_S) return this.end({ kind: 'stuck' })
      const pid = webContents.getOSProcessId()
      const memory = app.getAppMetrics().find((process) => process.pid === pid)?.memory
      if (memory && memory.workingSetSize > MAX_MEMORY_KB) return this.end({ kind: 'memory' })
      if (asked) return
      asked = true
      const heard = () => {
        asked = false
        silent = 0
      }
      webContents.mainFrame.executeJavaScript('0').then(heard, heard)
    }, 1000)
  }
}
