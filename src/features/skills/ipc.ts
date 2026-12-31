export const channels = {
  list: 'skills:list',
  delete: 'skills:delete',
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

/**
 * A `/name` that replays tool calls: a built-in skill or a macro the assistant
 * saved (save_macro).
 */
export interface Skill {
  name: string
  description: string
  /** In the order they are typed. */
  params: SkillParam[]
  steps: SkillStep[]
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
  /** Runs a skill; `args` is the rest of the prompt line after `/name`, `@` references resolved. */
  run(name: string, args: string): Promise<RunResult>
  /** Opens the skills page (/skills); main answers with an `open` event. */
  requestOpen(): Promise<void>
  onOpen(listener: () => void): () => void
}
