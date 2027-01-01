// How a browser tool is declared. One ToolSpec drives what the model gets (toModelTool), the
// argument validation (main/tools.ts) and the help text (help.ts).

/**
 * navigation: like the address bar, never needs approval.
 * history: reads the browsing history or the open stacks; no page access or approval, but like reading a page it
 * makes a later cross-site navigation in the run ask first.
 * bookmark: bookmarks a page of the browsing history or adds to its note; needs neither page access nor
 * approval, as it only ever adds, and tells the model nothing a page or the history holds.
 * macro: saves, lists or deletes macros; no page access, approval only after page or history
 * content was read in the run.
 * import: reads a file on the user's computer into history and stacks; no page access, needs no
 * browser; the user approves it when the model calls it (a typed skill is the user's own request).
 * stack: switches or closes stacks or their pages by name; no page access; closing asks the user
 * (like an action).
 * script: runs a program the model wrote, in a sealed page (scripts feature); needs the access its
 * `needs` ask for, and no approval: nothing it reads can leave that page, nor come back to the model.
 * update: updates the browser itself; needs no page, and the user approves it when the model calls it.
 * help: shows the user what the browser can do; needs nothing.
 * read: needs page access. action: needs page access and the user's approval.
 */
export type ToolKind =
  | 'navigation'
  | 'history'
  | 'bookmark'
  | 'macro'
  | 'import'
  | 'update'
  | 'stack'
  | 'script'
  | 'help'
  | 'read'
  | 'action'

/** Headings of the help listing, in its order. */
export const toolGroups = {
  navigation: 'Navigation',
  stacks: 'Tabs',
  history: 'History',
  page: 'Page',
  actions: 'Page actions',
  scripts: 'Scripts',
  macros: 'Macros',
  import: 'Import',
  update: 'Update',
  help: 'Help',
} as const
export type ToolGroup = keyof typeof toolGroups

export interface ToolParam {
  name: string
  type: 'string' | 'boolean' | 'integer' | 'array' | 'object'
  /** Read by the model and shown in the help. */
  description: string
  required?: boolean
  enum?: readonly string[]
  /** Longest string, if not the 10,000 characters of the others. */
  maxLength?: number
  /** For an array: the arguments of each of its objects; for an object: its own. */
  items?: readonly ToolParam[]
}

export interface ToolExample {
  input: Record<string, unknown>
  explanation: string
}

export interface ToolSpec {
  name: string
  group: ToolGroup
  kind: ToolKind
  /** Replayed by skills (read tools only inform the model). */
  replayable: boolean
  /**
   * Never offered to the model, refused if it calls one: run only by built-in skills or, if
   * replayable, as a macro step (going back and the like, which the user does with a button or key).
   */
  skillOnly?: boolean
  /** One line for the user (help), at most 80 characters. */
  summary: string
  /** What a person types to get it, for the user (help); left out where nobody would ask for it. */
  ask?: string
  /** When and how to use it, for the model. */
  description: string
  params: readonly ToolParam[]
  /** What comes back, for the user (help). */
  returns: string
  /** When the user is asked, if not simply always (actions); the rules themselves are in agent.ts. */
  approval?: string
  examples: readonly ToolExample[]
}

/** A tool as the model gets it. */
export interface ModelTool {
  name: string
  description: string
  input_schema: ObjectSchema
}

interface ObjectSchema {
  type: 'object'
  properties: Record<string, unknown>
  required: string[]
  additionalProperties: false
}

/** Read and action tools work on the page and need page access. */
export function needsPageAccess(tool: Pick<ToolSpec, 'kind'>): boolean {
  return tool.kind === 'read' || tool.kind === 'action'
}

function toSchema(params: readonly ToolParam[]): ObjectSchema {
  return {
    type: 'object',
    properties: Object.fromEntries(
      params.map((param) => [
        param.name,
        {
          ...(param.type === 'object' && param.items && toSchema(param.items)),
          type: param.type,
          description: param.description,
          ...(param.enum && { enum: [...param.enum] }),
          ...(param.type === 'array' && param.items && { items: toSchema(param.items) }),
        },
      ]),
    ),
    required: params.filter((param) => param.required).map((param) => param.name),
    additionalProperties: false,
  }
}

/** The definition sent to the model; summary, returns and examples stay out to keep it short. */
export function toModelTool({ name, description, params }: ToolSpec): ModelTool {
  return { name, description, input_schema: toSchema(params) }
}
