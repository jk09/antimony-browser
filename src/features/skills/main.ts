import { join } from 'node:path'
import { app, type BrowserWindow } from 'electron'
import type { MainContext } from '../../app/main/features'
import { createJsonStore } from '../../app/main/json-store'
import { checkStep, provideHelpTopics, provideMacros, replay } from '../agent/main'
import { onPageArea } from '../navigation/main'
import { promptCommands, renamedCommands } from '../prompt/ipc'
import {
  addedNeeds,
  describeChanges,
  describeNeeds,
  parseChangeKinds,
  parseNeeds,
  parseScript,
  provideSavedScripts,
  savedScriptsChanged,
} from '../scripts/main'
import { channels, type Skill, type SkillParam, type SkillScript, type SkillStep } from './ipc'
import { builtinSkills } from './shared/builtins'
import { bindArgs, extractParams, fillParams, NAME_PATTERN, PARAM_PATTERN } from './shared/params'

const MAX_STEPS = 50
const MAX_PARAMS = 10
const MAX_HINT = 80

const reserved = new Set([
  ...promptCommands.map((command) => command.name),
  ...Object.keys(renamedCommands),
  ...builtinSkills.map((skill) => skill.name),
])

/** What a macro does; `steps` is empty for a script. */
interface MacroVersion {
  description: string
  params: SkillParam[]
  steps: SkillStep[]
  script?: SkillScript
}

/** A macro as stored and, without `previous`, as save_macro sends it. */
export interface MacroDefinition extends MacroVersion {
  name: string
  /** The version before the last change of a script. */
  previous?: MacroVersion
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function parseStep(value: unknown): SkillStep {
  if (!isRecord(value) || typeof value['tool'] !== 'string' || !isRecord(value['input'])) {
    throw new TypeError('a step is { tool, input }')
  }
  const input: SkillStep['input'] = {}
  for (const [key, item] of Object.entries(value['input'])) {
    if (!['string', 'number', 'boolean'].includes(typeof item)) {
      throw new TypeError(`step input ${key} must be a string, number or boolean`)
    }
    input[key] = item as string | number | boolean
  }
  const step = { tool: value['tool'], input }
  checkStep(step)
  return step
}

function parseParam(value: unknown): SkillParam {
  if (!isRecord(value) || typeof value['name'] !== 'string' || !PARAM_PATTERN.test(value['name'])) {
    throw new TypeError('a parameter is { name, hint }; name: letters, digits and _, up to 32')
  }
  const hint = value['hint'] ?? ''
  if (typeof hint !== 'string' || hint.length > MAX_HINT) {
    throw new TypeError(`parameter hint: up to ${MAX_HINT} characters`)
  }
  return { name: value['name'].toLowerCase(), hint: hint.trim() }
}

/**
 * Throws a TypeError (read by the model) unless `value` is a valid macro. Without `params`
 * (macros stored by earlier versions) the parameters come from the steps, without hints.
 */
export function parseMacro(value: unknown): MacroDefinition {
  const macro = parseDefinition(value)
  if (reserved.has(macro.name)) throw new TypeError(`/${macro.name} is a built-in command`)
  return macro
}

function parseDefinition(value: unknown): MacroDefinition {
  if (!isRecord(value)) throw new TypeError('expected { name, description, params, steps }')
  const { name } = value
  if (typeof name !== 'string' || !NAME_PATTERN.test(name)) {
    throw new TypeError('name: lowercase letters, digits and -, starting with a letter, up to 32')
  }
  // Only the store has one; the assistant's arguments are checked against the tool's.
  const previous = value['previous'] === undefined ? null : parseVersion(value['previous'])
  return { name, ...parseVersion(value), ...(previous && { previous }) }
}

function parseVersion(value: unknown): MacroVersion {
  if (!isRecord(value)) throw new TypeError('expected { description, params, steps }')
  const { description, steps, script } = value
  if (typeof description !== 'string' || description.length > 200) {
    throw new TypeError('description: up to 200 characters')
  }
  if (script !== undefined) {
    // The store keeps an empty list.
    if (Array.isArray(steps) ? steps.length > 0 : steps !== undefined)
      throw new TypeError('give either steps or script, not both')
    return { description, steps: [], ...parseScriptMacro(script, value['params'] ?? []) }
  }
  if (!Array.isArray(steps) || steps.length === 0 || steps.length > MAX_STEPS) {
    throw new TypeError(`a macro has 1 to ${MAX_STEPS} steps`)
  }
  const parsedSteps = steps.map(parseStep)
  const used = extractParams(parsedSteps)
  const raw = value['params'] ?? used.map((param) => ({ name: param, hint: '' }))
  const params = parseParams(raw)
  const names = params.map((param) => param.name)
  const undeclared = used.filter((param) => !names.includes(param))
  if (undeclared.length > 0) {
    throw new TypeError(`undeclared parameter(s): ${undeclared.map((p) => `{{${p}}}`).join(', ')}`)
  }
  const unused = names.filter((param) => !used.includes(param))
  if (unused.length > 0) {
    throw new TypeError(`parameter(s) not used in any step: ${unused.join(', ')}`)
  }
  return { description, params, steps: parsedSteps }
}

function parseParams(raw: unknown): SkillParam[] {
  if (!Array.isArray(raw) || raw.length > MAX_PARAMS) {
    throw new TypeError(`params: a list of up to ${MAX_PARAMS} parameters`)
  }
  const params = raw.map(parseParam)
  if (new Set(params.map((param) => param.name)).size !== params.length) {
    throw new TypeError('parameter names must differ')
  }
  return params
}

function parseScriptMacro(value: unknown, rawParams: unknown) {
  if (!isRecord(value)) throw new TypeError('script is { title, code, needs }')
  const { title, code } = parseScript(value)
  const params = parseParams(rawParams)
  // Their values are never put into the code: it has to read them.
  const unused = params.filter(({ name }) => !code.includes(name)).map(({ name }) => name)
  if (unused.length > 0) {
    throw new TypeError(
      `parameter(s) the code doesn't read from params (names are lowercase): ${unused.join(', ')}`,
    )
  }
  const changes = value['changes']
  return {
    params,
    script: {
      title,
      code,
      needs: String(value['needs']),
      ...(typeof changes === 'string' && changes.trim() && { changes }),
    },
  }
}

const toSkill = ({ previous, ...macro }: MacroDefinition): Skill => ({
  ...macro,
  ...(macro.script && {
    reads: describeNeeds(parseNeeds(macro.script.needs)),
    asks: describeChanges(parseChangeKinds(macro.script.changes)),
  }),
  ...(previous && { previous: true as const }),
  builtin: false,
})

/** What the new version can do that the script before it couldn't. */
function added(before: MacroVersion | undefined, now: MacroVersion): string[] {
  if (!before?.script || !now.script) return []
  const could = parseChangeKinds(before.script.changes)
  const more = parseChangeKinds(now.script.changes).filter((kind) => !could.includes(kind))
  return [
    ...addedNeeds(parseNeeds(before.script.needs), parseNeeds(now.script.needs)).map(
      (what) => `read ${what}`,
    ),
    ...describeChanges(more).map((what) => `ask to ${what}`),
  ]
}

/** skills.json: `{ "skills": [{ name, description, params, steps or script, previous? }] }`. */
interface StoredSkills {
  skills: MacroDefinition[]
}

/**
 * A macro saved before its name became a built-in command (`help`) keeps working as `help-macro`;
 * refusing it would drop the whole file.
 */
function freeNames(macros: MacroDefinition[]): MacroDefinition[] {
  const taken = new Set([...reserved, ...macros.map((macro) => macro.name)])
  return macros.map((macro) => {
    if (!reserved.has(macro.name)) return macro
    const base = `${macro.name.slice(0, 23)}-macro`
    let name = base
    for (let n = 2; taken.has(name); n++) name = `${base}-${n}`
    taken.add(name)
    return { ...macro, name }
  })
}

/** Tools a macro may have been saved with under a former name → their name now. */
const renamedTools: Readonly<Record<string, string>> = {
  new_stack: 'new_tab',
  switch_stack: 'switch_tab',
  move_stack: 'move_tab',
}

/** A macro saved when tabs were called stacks: its steps with today's tool and argument names. */
function withTabs(macro: unknown): unknown {
  if (!isRecord(macro) || !Array.isArray(macro['steps'])) return macro
  const steps = macro['steps'].map((step: unknown) => {
    if (!isRecord(step) || typeof step['tool'] !== 'string') return step
    const tool = Object.hasOwn(renamedTools, step['tool']) ? renamedTools[step['tool']] : null
    if (!tool || !isRecord(step['input'])) return step
    const { stack, ...input } = step['input']
    return { ...step, tool, input: stack === undefined ? input : { tab: stack, ...input } }
  })
  return { ...macro, steps }
}

function parseStore(raw: unknown): StoredSkills {
  if (!isRecord(raw) || !Array.isArray(raw['skills'])) throw new TypeError('expected { skills }')
  return { skills: freeNames(raw['skills'].map(withTabs).map(parseDefinition)) }
}

/** A macro as the previous version of the one that replaces it: only one is kept. */
const withoutName = ({ name: _name, previous: _previous, ...version }: MacroDefinition) => version

export function register({ ipc, everyWindow }: MainContext): void {
  const store = createJsonStore(join(app.getPath('userData'), 'skills.json'), {
    parse: parseStore,
    fallback: (): StoredSkills => ({ skills: [] }),
  })
  const macros = () => store.get().skills
  const macroNamed = (name: unknown) => macros().find((macro) => macro.name === name)
  const saved = (): Skill[] => macros().map(toSkill)
  const persist = (skills: MacroDefinition[]) => {
    store.set({ skills })
    everyWindow.send(channels.listChanged, list())
    savedScriptsChanged()
  }
  /** Replaces the macro of that name; a script that is replaced stays as the previous version. */
  const put = (macro: MacroDefinition) => {
    const before = macroNamed(macro.name)
    const { previous: _, ...version } = macro
    const kept = before?.script ? { previous: withoutName(before) } : {}
    persist([...macros().filter((other) => other !== before), { ...version, ...kept }])
    return before
  }
  app.on('will-quit', () => store.flush())

  const list = (): Skill[] =>
    [...builtinSkills, ...saved()].sort((a, b) => a.name.localeCompare(b.name))
  const find = (name: unknown) => list().find((skill) => skill.name === name)
  const remove = (name: unknown) => {
    const skill = find(name)
    if (!skill || skill.builtin) throw new TypeError(`No macro /${String(name)}`)
    persist(macros().filter((other) => other.name !== skill.name))
  }
  const restorePrevious = (name: unknown) => {
    const macro = macroNamed(name)
    if (!macro?.previous) throw new TypeError(`No earlier version of /${String(name)}`)
    const back = { name: macro.name, ...macro.previous, previous: withoutName(macro) }
    persist([...macros().filter((other) => other !== macro), back])
  }

  // Macros are created and changed only by the assistant, from requests typed in the prompt.
  provideMacros({
    list: saved,
    save(definition) {
      const macro = parseMacro(definition)
      const before = put(macro)
      return { ...toSkill(macro), added: added(before, macro) }
    },
    delete: remove,
  })
  provideSavedScripts({
    get: (name) => macroNamed(name)?.script ?? null,
    names: () => macros().flatMap((macro) => (macro.script ? [macro.name] : [])),
  })

  // /help and the help tool list the commands, built-in skills and macros next to the tools.
  provideHelpTopics(() => ({ commands: promptCommands, skills: list() }))

  everyWindow.handle(channels.list, () => list())
  everyWindow.handle(channels.delete, (name) => remove(name))
  everyWindow.handle(channels.restorePrevious, (name) => restorePrevious(name))
  // The skills page opens in the browser window.
  everyWindow.handle(channels.requestOpen, () => ipc.send(channels.open, null))
  // A skill runs on the page of the window it was typed in.
  const run = async (window: BrowserWindow, name: unknown, args: unknown) => {
    const skill = find(name)
    if (!skill) throw new TypeError(`Unknown skill /${String(name)}`)
    if (typeof args !== 'string' || args.length > 10_000)
      throw new TypeError('args must be a string')
    const bound = bindArgs(skill.params, args)
    if ('error' in bound) return { ok: false, error: bound.error }
    return replay(
      window,
      `/${skill.name}${args.trim() ? ` ${args.trim()}` : ''}`,
      skill.script
        ? [{ tool: 'run_script', input: { ...skill.script, args: bound.values } }]
        : fillParams(skill.steps, bound.values),
    )
  }
  onPageArea(({ window, ipc: own }) =>
    own.handle(channels.run, (name, args) => run(window, name, args)),
  )
}
