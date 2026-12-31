const MAX_SUGGESTIONS = 4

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

/**
 * Names containing what was typed, or a typo away from it, the closest first; else names that are
 * one of its words (`translate_page` → `translate`). Names may start with a slash.
 */
export function closeNames(typed: string, names: string[]): string[] {
  const score = (name: string) => {
    const bare = name.replace(/^\//, '')
    const edits = distance(typed, bare)
    if (typed.length > 1 && bare.includes(typed)) return Math.min(edits, 1)
    return edits <= Math.max(1, Math.floor(typed.length / 3)) ? edits : Infinity
  }
  const close = names
    .map((name) => ({ name, score: score(name) }))
    .filter((candidate) => candidate.score < Infinity)
    .sort((a, b) => a.score - b.score)
    .slice(0, MAX_SUGGESTIONS)
    .map((candidate) => candidate.name)
  if (close.length > 0) return close
  const words = typed.split(/[-_]/)
  return names.filter((name) => words.includes(name.replace(/^\//, ''))).slice(0, MAX_SUGGESTIONS)
}
