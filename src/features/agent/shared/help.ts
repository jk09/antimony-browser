// The text of /help and of the help tool: what a newcomer can type, everything there is, or the
// details of one name.
import { closeNames } from '../../../shared/close-names'
import { resultKinds } from '../../../shared/result-kind'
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
  ai?: boolean
}

export interface HelpSkill {
  name: string
  description: string
  params: { name: string; hint: string; optional?: boolean }[]
  builtin: boolean
  ai?: boolean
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

const indent = (text: string, by = 2) => text.replace(/^(?=.)/gm, ' '.repeat(by))

const toolUsage = (tool: ToolSpec) =>
  [
    tool.name,
    ...tool.params.map((param) => (param.required ? `<${param.name}>` : `[${param.name}]`)),
  ].join(' ')
const commandUsage = (command: HelpCommand) => `/${command.name} ${command.usage}`.trimEnd()
const label = (item: { ai?: boolean }) => resultKinds[item.ai ? 'ai' : 'script'].label
const kindLine = (item: { ai?: boolean }) => {
  const kind = resultKinds[item.ai ? 'ai' : 'script']
  return `${kind.label}: ${kind.meaning}.`
}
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

/** Words a newcomer meets on the screen, each with the names it is asked by. */
const words: { names: string[]; text: string }[] = [
  {
    names: ['skill'],
    text: 'Skill: something the browser can do that has a name you type, such as /bookmark or /link-summaries. Type / to see them all.',
  },
  {
    names: ['macro'],
    text: 'Macro: a skill you made yourself. Ask “go to wikipedia.org and save it as /wiki”; from then on /wiki repeats exactly that.',
  },
  {
    names: ['tab', 'stack'],
    text: 'Tab: what you visit goes into the current tab, which keeps all its pages. They are listed on the left, or above the page as breadcrumbs; click one to go to it.',
  },
  {
    names: ['graph', 'chart', 'diagram', 'table', 'script'],
    text: 'Graph, chart or table: ask the AI, for example “draw a graph of the sites I visited this week”. It writes a small script that makes it from your real history, bookmarks or tabs and shows it in a tab.',
  },
  {
    names: ['tidy', 'duplicate', 'duplicate tab'],
    text: 'Tidying up: ask the AI, for example “close my duplicate tabs”. It shows a list of what it would close, and nothing happens until you allow it. /history-tabs brings closed tabs back.',
  },
  {
    names: ['page access', 'page-access'],
    text: 'Page access: whether the AI may read the page you see. Click + in the prompt and pick “This page” to turn it on; its × at the top of the prompt turns it off. It still asks before it clicks or types.',
  },
]
const wordNamed = (name: string) =>
  words.find((word) => word.names.some((known) => name === known || name === `${known}s`))

/** What the overview suggests typing, if these exist. */
const starters = ['/bookmark', '/history bread', '/settings']
const requests = ['add_bookmark', 'search_history', 'run_script', 'read_page']

/** /help: the three things one can type, with examples, and the words on the screen. */
function overview(tools: readonly ToolSpec[], topics: HelpTopics, access: HelpAccess): string {
  const names = new Set([...topics.commands, ...topics.skills].map((item) => `/${item.name}`))
  const macros = topics.skills.filter((skill) => !skill.builtin)
  const asks = requests.flatMap((name) => {
    const tool = tools.find((candidate) => candidate.name === name)
    if (!tool?.ask) return []
    const needed = accessOf(tool, access)
    return [indent(`${tool.ask}${needed && !needed.on ? ` (turn on ${needed.label} first)` : ''}`)]
  })
  return [
    'You can type three things in the prompt.',
    section('1. A web address opens the page in a new tab.', [indent('wikipedia.org')]),
    section('2. A command starts with / and runs at once.', [
      ...starters.filter((line) => names.has(line.split(' ')[0]!)).map((line) => indent(line)),
      indent('Type / alone to see all of them. The list marks each one:'),
      ...(['script', 'ai'] as const).map((kind) =>
        indent(`${resultKinds[kind].label} – ${resultKinds[kind].meaning}`, 4),
      ),
    ]),
    section('3. Anything else is a request to the AI, in your own words.', [
      ...asks,
      indent('It asks you before it clicks, types or closes anything.'),
    ]),
    ...(macros.length > 0
      ? [
          section(
            'Your macros',
            macros.map((skill) => entry(skillUsage(skill), skill.description)),
          ),
        ]
      : []),
    section(
      'Words you will meet',
      words.map((word) => indent(word.text)),
    ),
    '/help history explains one command, /help all lists everything.',
  ].join('\n\n')
}

/** /help all: every command, skill and macro, then the assistant's tools. */
function reference(tools: readonly ToolSpec[], topics: HelpTopics, access: HelpAccess): string {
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
          const how = tool.ask ? `\nAsk: ${tool.ask}` : ''
          return entry(toolUsage(tool), `${tool.summary}${note && ` (${note})`}${how}`)
        }),
      ),
    )
  }
  const skills = (builtin: boolean) =>
    topics.skills
      .filter((skill) => skill.builtin === builtin)
      .map((skill) => entry(`${skillUsage(skill)} · ${label(skill)}`, skill.description))
  const macros = skills(false)
  return [
    section(
      'Commands (type them in the prompt)',
      topics.commands.map((command) =>
        entry(`${commandUsage(command)} · ${label(command)}`, command.description),
      ),
    ),
    section('Built-in skills (type them too)', skills(true)),
    section('Your macros', macros.length > 0 ? macros : [indent('None saved yet.')]),
    'Assistant tools\nYou can’t type these names: the AI uses the tools when you ask for something in your own words.',
    ...sections,
    '/help <name> shows arguments and examples.',
  ].join('\n\n')
}

function argument(param: ToolParam): string {
  const type = param.enum ? param.enum.join(' | ') : param.type
  const lines = [
    `${param.name} – ${type}, ${param.required ? 'required' : 'optional'}`,
    indent(param.description),
    ...(param.items
      ? [
          indent(param.type === 'array' ? 'Each has:' : 'It has:'),
          ...param.items.map((p) => indent(argument(p), 4)),
        ]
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
    `${toolUsage(tool)}\n${tool.summary}\nA tool of the assistant, not a command.${tool.ask ? ` Ask for it in your own words: ${tool.ask}` : ''}`,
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
    `${commandUsage(command)}\n${command.description}\n${kindLine(command)}`,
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
    [
      skillUsage(skill),
      skill.builtin ? 'Built-in skill' : 'Your macro',
      skill.description,
      kindLine(skill),
    ]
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

/**
 * The help for `name`: a word on the screen, a tool, a command, skill or macro (with or without
 * `/`), `all` for everything, or the overview for ''. A name with several meanings shows them all;
 * with `/` only the command, skill or macro.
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
  if (asked === 'all') return { found: true, text: reference(tools, topics, access) }

  const bare = asked.replace(/^\//, '')
  const named = (item: { name: string }) => item.name === bare
  const word = wordNamed(name.trim().toLowerCase())
  const details = [
    ...(word ? [word.text] : []),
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
    text: `Nothing here is named ${asked}.${close.length > 0 ? ` Did you mean ${close.join(', ')}?` : ''} /help shows what you can type.`,
  }
}
