// The text of /help and of the help tool: a listing of everything, or the details of one name.
import {
  needsPageAccess,
  toolGroups,
  type ToolGroup,
  type ToolParam,
  type ToolSpec,
} from './tool-spec'

export interface HelpCommand {
  name: string
  usage: string
  description: string
  options?: string[]
}

export interface HelpSkill {
  name: string
  description: string
  params: { name: string; hint: string; optional?: boolean }[]
  builtin: boolean
}

export interface HelpTopics {
  commands: readonly HelpCommand[]
  /** Built-in skills and the user's macros. */
  skills: readonly HelpSkill[]
}

export interface HelpAccess {
  pageAccess: boolean
  historyAccess: boolean
}

export interface HelpText {
  /** False when nothing has the name; the text then says so and suggests close ones. */
  found: boolean
  text: string
}

const MAX_SUGGESTIONS = 4

const indent = (text: string, by = 2) => text.replace(/^(?=.)/gm, ' '.repeat(by))

const toolUsage = (tool: ToolSpec) =>
  [
    tool.name,
    ...tool.params.map((param) => (param.required ? `<${param.name}>` : `[${param.name}]`)),
  ].join(' ')
const commandUsage = (command: HelpCommand) => `/${command.name} ${command.usage}`.trimEnd()
const skillUsage = (skill: HelpSkill) =>
  [
    `/${skill.name}`,
    ...skill.params.map((param) => (param.optional ? `[${param.name}]` : `<${param.name}>`)),
  ].join(' ')

/** The access a tool needs, if any: its name and whether it is on. */
function accessOf(tool: ToolSpec, access: HelpAccess) {
  if (needsPageAccess(tool)) {
    return { label: 'page access', command: '/page-access on', on: access.pageAccess }
  }
  if (tool.kind === 'history') {
    return { label: 'history access', command: '/history-access on', on: access.historyAccess }
  }
  return null
}

/** `off, turn on with …` for a tool that can't be used now, else ''. */
function offNote(tool: ToolSpec, access: HelpAccess): string {
  const needed = accessOf(tool, access)
  return needed && !needed.on ? `off, turn on with ${needed.command}` : ''
}

function entry(usage: string, description: string): string {
  return indent(description ? `${usage}\n${indent(description)}` : usage)
}

const section = (heading: string, entries: string[]) => [heading, ...entries].join('\n')

function overview(tools: readonly ToolSpec[], topics: HelpTopics, access: HelpAccess): string {
  const sections: string[] = []
  for (const group of Object.keys(toolGroups) as ToolGroup[]) {
    const members = tools.filter((tool) => tool.group === group)
    if (members.length === 0) continue
    const notes = members.map((tool) => offNote(tool, access))
    // One note on the heading when it holds for the whole group, else on the tools it holds for.
    const shared = notes.every((note) => note === notes[0]) ? notes[0]! : ''
    sections.push(
      section(
        `${toolGroups[group]}${shared && ` – ${shared}`}`,
        members.map((tool, index) => {
          const note = shared ? '' : notes[index]!
          return entry(toolUsage(tool), `${tool.summary}${note && ` (${note})`}`)
        }),
      ),
    )
  }
  const skills = (builtin: boolean) =>
    topics.skills
      .filter((skill) => skill.builtin === builtin)
      .map((skill) => entry(skillUsage(skill), skill.description))
  const macros = skills(false)
  return [
    'Ask for these in your own words; the assistant uses the tools for you.',
    ...sections,
    section(
      'Commands (type them in the prompt)',
      topics.commands.map((command) => entry(commandUsage(command), command.description)),
    ),
    section('Built-in skills', skills(true)),
    section('Your macros', macros.length > 0 ? macros : [indent('None saved yet.')]),
    '/help <name> shows arguments and examples.',
  ].join('\n\n')
}

function argument(param: ToolParam): string {
  const type = param.enum ? param.enum.join(' | ') : param.type
  const lines = [
    `${param.name} – ${type}, ${param.required ? 'required' : 'optional'}`,
    indent(param.description),
    ...(param.items
      ? [indent('Each has:'), ...param.items.map((p) => indent(argument(p), 4))]
      : []),
  ]
  return lines.join('\n')
}

function toolDetail(tool: ToolSpec, access: HelpAccess): string {
  const needed = accessOf(tool, access)
  const approval =
    tool.kind === 'action' ? 'your approval' : tool.approval && `your approval ${tool.approval}`
  const needs = [
    ...(needed ? [`${needed.label} (${needed.on ? 'on' : offNote(tool, access)})`] : []),
    ...(approval ? [approval] : []),
  ]
  return [
    `${toolUsage(tool)}\n${tool.summary}`,
    ...(tool.params.length > 0
      ? [
          section(
            'Arguments',
            tool.params.map((param) => indent(argument(param))),
          ),
        ]
      : []),
    `Returns: ${tool.returns}`,
    `Needs: ${needs.join('; ') || 'nothing'}`,
    section(
      'Examples',
      tool.examples.map(({ input, explanation }) => entry(JSON.stringify(input), explanation)),
    ),
  ].join('\n\n')
}

function commandDetail(command: HelpCommand): string {
  return [
    `${commandUsage(command)}\n${command.description}`,
    ...(command.options?.length
      ? [
          section(
            'Examples',
            command.options.map((option) => indent(`/${command.name} ${option}`)),
          ),
        ]
      : []),
  ].join('\n\n')
}

function skillDetail(skill: HelpSkill): string {
  return [
    [skillUsage(skill), skill.builtin ? 'Built-in skill' : 'Your macro', skill.description]
      .filter(Boolean)
      .join('\n'),
    ...(skill.params.length > 0
      ? [
          section(
            'Arguments',
            skill.params.map((param) =>
              entry(`${param.name} – ${param.optional ? 'optional' : 'required'}`, param.hint),
            ),
          ),
        ]
      : []),
  ].join('\n\n')
}

/** Edits (insert, delete, replace) that turn `a` into `b`. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        row[j]! + 1,
        next[j - 1]! + 1,
        row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    }
    row = next
  }
  return row[b.length]!
}

/** Names containing what was typed, or a typo away from it; the closest first. */
function closeNames(typed: string, names: string[]): string[] {
  const score = (name: string) => {
    const bare = name.replace(/^\//, '')
    const edits = distance(typed, bare)
    if (typed.length > 1 && bare.includes(typed)) return Math.min(edits, 1)
    return edits <= Math.max(1, Math.floor(typed.length / 3)) ? edits : Infinity
  }
  return names
    .map((name) => ({ name, score: score(name) }))
    .filter((candidate) => candidate.score < Infinity)
    .sort((a, b) => a.score - b.score)
    .slice(0, MAX_SUGGESTIONS)
    .map((candidate) => candidate.name)
}

/**
 * The help for `name`: a tool, a command, skill or macro (with or without `/`), or everything for
 * ''. A name that is both a tool and a command or skill shows both; with `/` only the latter.
 */
export function formatHelp(
  name: string,
  specs: readonly ToolSpec[],
  topics: HelpTopics,
  access: HelpAccess,
): HelpText {
  // Skill-only tools are reached through their skill, which is listed.
  const tools = specs.filter((tool) => !tool.skillOnly)
  const asked = name.trim().split(/\s+/)[0]!.toLowerCase()
  if (!asked) return { found: true, text: overview(tools, topics, access) }

  const bare = asked.replace(/^\//, '')
  const named = (item: { name: string }) => item.name === bare
  const details = [
    ...(asked === bare ? tools.filter(named).map((tool) => toolDetail(tool, access)) : []),
    ...topics.commands.filter(named).map(commandDetail),
    ...topics.skills.filter(named).map(skillDetail),
  ]
  if (details.length > 0) return { found: true, text: details.join('\n\n') }

  const close = closeNames(bare, [
    ...tools.map((tool) => tool.name),
    ...[...topics.commands, ...topics.skills].map((item) => `/${item.name}`),
  ])
  return {
    found: false,
    text: `No tool, command or skill is named ${asked}.${close.length > 0 ? ` Did you mean ${close.join(', ')}?` : ''} /help lists everything.`,
  }
}
