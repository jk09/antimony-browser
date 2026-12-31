import type { ScriptProblem, ScriptReads } from '../ipc'

const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`

const day = (at: number, options: Intl.DateTimeFormatOptions = {}) =>
  new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', ...options })

/** `24 December – 31 December`, with years unless both are in this one. */
function period(first: number, last: number, now: number): string {
  const year = new Date(now).getFullYear()
  const outside = [first, last].some((at) => new Date(at).getFullYear() !== year)
  const options: Intl.DateTimeFormatOptions = outside ? { year: 'numeric' } : {}
  const [from, to] = [day(first, options), day(last, options)]
  return from === to ? from : `${from} – ${to}`
}

/** What the result was made from, as main counted it: true whatever the result itself says. */
export function describeReads(reads: ScriptReads, now = Date.now()): string {
  const { visits, bookmarks, tabs, page } = reads
  const parts = [
    ...(visits
      ? [
          `${count(visits.count, 'visit', 'visits')} in your history` +
            (visits.first !== null && visits.last !== null
              ? ` (${period(visits.first, visits.last, now)}${visits.cut ? '; older ones are missing' : ''})`
              : ''),
        ]
      : []),
    ...(bookmarks !== undefined ? [count(bookmarks, 'bookmark', 'bookmarks')] : []),
    ...(tabs !== undefined ? [count(tabs, 'open tab', 'open tabs')] : []),
    ...(page !== undefined ? [`the page “${page}”`] : []),
  ]
  return parts.length > 0 ? `From ${parts.join(', ')}` : 'From none of your data'
}

/** Why the result is missing or incomplete, for the user. */
export function describeProblem(problem: ScriptProblem): string {
  switch (problem.kind) {
    case 'error':
      return `The script reported an error: ${problem.message}`
    case 'slow':
      return 'The script was ended because it did not finish in 30 seconds.'
    case 'stuck':
      return 'The script was ended because it stopped reacting.'
    case 'memory':
      return 'The script was ended because it used too much memory.'
    case 'crashed':
      return 'The page with the result crashed.'
  }
}
