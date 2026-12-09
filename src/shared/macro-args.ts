// The argument syntax of `/name …` macros, shared by skills (binding arguments in main) and
// prompt (the faint hint of the arguments still to type). Pure code: no electron, Node or React.
import type { Skill } from '../features/skills/ipc'

/** Splits an argument line on whitespace; "double" or 'single' quotes group words. */
export function parseArgs(line: string): string[] {
  const args: string[] = []
  for (const [, double, single, plain] of line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)) {
    args.push(double ?? single ?? plain ?? '')
  }
  return args
}

/** `<name: hint>`, or `<name>` without a hint; `[name: hint]` for an optional parameter. */
export const paramLabel = (param: Skill['params'][number]) => {
  const inside = `${param.name}${param.hint ? `: ${param.hint}` : ''}`
  return param.optional ? `[${inside}]` : `<${inside}>`
}

/**
 * The faint hint shown after `/name …` while a macro is typed: the parameters not yet started,
 * e.g. `<term: search term>`; '' when nothing is missing. `args` is the text after `/name`
 * (with its leading space). An argument being typed (no space after it yet) counts as started.
 */
export function argumentHint(params: Skill['params'], args: string): string {
  if (params.length === 0) return ''
  if (args !== '' && !/^\s/.test(args)) return ''
  const typed = parseArgs(args).length
  // The last parameter takes the rest of the line, so once it is started nothing is missing.
  const missing = params.slice(typed)
  if (missing.length === 0) return ''
  const label = missing.map(paramLabel).join(' ')
  return args === '' ? ` ${label}` : /\s$/.test(args) ? label : ` ${label}`
}
