export const channels = {
  state: 'scripts:state',
  code: 'scripts:code',
  runAgain: 'scripts:run-again',
  answer: 'scripts:answer',
  stateChanged: 'scripts:state-changed',
} as const

/** What a script really read, counted by main while it handed the data out. */
export interface ScriptReads {
  visits?: {
    count: number
    /** Epoch milliseconds of the oldest and the newest visit; null without any. */
    first: number | null
    last: number | null
    /** There were more than a script gets: the oldest are missing. */
    cut: boolean
  }
  bookmarks?: number
  tabs?: number
  /** Title, else address, of the page read. */
  page?: string
}

/** Why there is no result, or no more of it. */
export type ScriptProblem =
  /** The script reported an error itself, or the browser found one in its code. */
  | { kind: 'error'; message: string }
  /** It drew nothing in time, stopped reacting, or took too much memory. */
  | { kind: 'slow' | 'stuck' | 'memory' }
  /** Its process ended by itself. */
  | { kind: 'crashed' }

/** Changes a script asks for; nothing happens before the user allows them. */
export interface ScriptQuestion {
  id: number
  /** `close 4 tabs and open 2 pages` */
  summary: string
  /** Every change, naming each tab, page and address in full. */
  lines: string[]
  /** It closes something, which can be brought back. */
  closes: boolean
}

/** The result a window shows. */
export interface ScriptState {
  title: string
  status: 'running' | 'done' | 'failed'
  reads: ScriptReads
  /** What it may ask to do, in the user's words. */
  mayAsk: string[]
  question: ScriptQuestion | null
  problem: ScriptProblem | null
  /** The view is gone: the chrome UI says why in its place. */
  ended: boolean
}

export interface ScriptsApi {
  /** The result shown in the page area; null while that has a web page or nothing. */
  state(): Promise<ScriptState | null>
  /** The code of the script whose result is shown. */
  code(): Promise<string>
  /** Runs the shown script again, on the data as it is now. */
  runAgain(): Promise<void>
  /** Allows or refuses the question with this id, for this one list only. */
  answer(id: number, allow: boolean): Promise<void>
  onStateChanged(listener: (state: ScriptState | null) => void): () => void
}
