// Pure helpers for skill names, parameters and arguments (main and UI).
import { parseArgs } from '../../../shared/macro-args'
import type { Skill, SkillStep } from '../ipc'

export const NAME_PATTERN = /^[a-z][a-z0-9-]{0,31}$/
export const PARAM_PATTERN = /^[a-z][a-z0-9_]{0,31}$/i
const PLACEHOLDER = /\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/gi

/** Parameter names used in the steps' string inputs, in order of first use. */
export function extractParams(steps: SkillStep[]): string[] {
  const names: string[] = []
  for (const step of steps) {
    for (const value of Object.values(step.input)) {
      if (typeof value !== 'string') continue
      for (const [, name] of value.matchAll(PLACEHOLDER)) {
        const key = name!.toLowerCase()
        if (!names.includes(key)) names.push(key)
      }
    }
  }
  return names
}

/** Steps with every {{parameter}} replaced by its value. */
export function fillParams(steps: SkillStep[], values: Record<string, string>): SkillStep[] {
  return steps.map((step) => ({
    tool: step.tool,
    input: Object.fromEntries(
      Object.entries(step.input).map(([key, value]) => [
        key,
        typeof value === 'string'
          ? value.replace(PLACEHOLDER, (_, name: string) => values[name.toLowerCase()] ?? '')
          : value,
      ]),
    ),
  }))
}

/** Maps arguments to parameters; the last parameter takes the rest of the line. */
export function bindArgs(
  params: Skill['params'],
  line: string,
): { values: Record<string, string> } | { error: string } {
  const args = parseArgs(line)
  if (params.length === 0) {
    return args.length === 0 ? { values: {} } : { error: 'This macro takes no arguments' }
  }
  const missing = params.slice(args.length).filter((param) => !param.optional)
  if (missing.length > 0) return { error: `Missing ${missing.map((p) => `<${p.name}>`).join(' ')}` }
  const values: Record<string, string> = {}
  params.forEach((param, index) => {
    values[param.name] =
      index === params.length - 1 ? args.slice(index).join(' ') : (args[index] ?? '')
  })
  return { values }
}

/** `/name <param> …` */
export function signature(skill: Pick<Skill, 'name' | 'params'>): string {
  return [
    `/${skill.name}`,
    ...skill.params.map((param) => (param.optional ? `[${param.name}]` : `<${param.name}>`)),
  ].join(' ')
}
