export const channels = {
  list: 'skills:list',
  delete: 'skills:delete',
  restorePrevious: 'skills:restore-previous',
  run: 'skills:run',
  // /skills: the UI asks main to open the skills page (main relays it, as for Recall).
  requestOpen: 'skills:request-open',
  // main → UI
  listChanged: 'skills:list-changed',
  open: 'skills:open',
} as const

/** One tool call of a macro; string inputs may contain {{parameter}} placeholders. */
export interface SkillStep {
  tool: string
  input: Record<string, string | number | boolean>
}

/** A parameter typed after `/name`, with a hint of what to type. */
export interface SkillParam {
  name: string
  /** Shown faintly while the macro is typed; '' for none. */
  hint: string
  /** May be left out (its value is ''); only built-in skills have these, and only at the end. */
  optional?: boolean
}

/** What a macro runs in a sealed page instead of steps (scripts). */
export interface SkillScript {
  /** What the result shows; names its tab. */
  title: string
  code: string
  /** What it reads: `history:30, tabs`. */
  needs: string
  /** What it may ask to change: `close, open`. */
  changes?: string
}

/**
 * A `/name` that replays tool calls: a built-in skill or a macro the assistant
 * saved (save_macro).
 */
export interface Skill {
  name: string
  description: string
  /** In the order they are typed. */
  params: SkillParam[]
  /** None for a script. */
  steps: SkillStep[]
  script?: SkillScript
  /** What it reads, in the user's words; for a script. */
  reads?: string[]
  /** What it may ask to do, in the user's words; for a script. */
  asks?: string[]
  /** The version before the last change is kept (scripts). */
  previous?: true
  /** A step asks the model for its result (/link-summaries, /translate); macros never do. */
  ai?: boolean
  /** Shipped with the app (/bookmark, /translate); can't be changed or deleted. */
  builtin: boolean
}

export interface RunResult {
  ok: boolean
  error?: string
}

export interface SkillsApi {
  /** Built-in skills and macros, sorted by name. */
  list(): Promise<Skill[]>
  onListChanged(listener: (skills: Skill[]) => void): () => void
  delete(name: string): Promise<void>
  /** Swaps a macro with the version before its last change. */
  restorePrevious(name: string): Promise<void>
  /** Runs a skill; `args` is the rest of the prompt line after `/name`, `@` references resolved. */
  run(name: string, args: string): Promise<RunResult>
  /** Opens the skills page (/skills); main answers with an `open` event. */
  requestOpen(): Promise<void>
  onOpen(listener: () => void): () => void
}
