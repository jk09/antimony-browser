const sets = ['abcdefghijkmnopqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '!#$%&*+-=?@_']

/**
 * A password with at least one lower- and upper-case letter, digit and symbol, without characters
 * that look alike. `random(max)` returns an unbiased integer from 0 to max - 1.
 */
export function generatePassword(random: (max: number) => number, length = 20): string {
  const all = sets.join('')
  const pick = (from: string) => from[random(from.length)]!
  const chars = [
    ...sets.map(pick),
    ...Array.from({ length: length - sets.length }, () => pick(all)),
  ]
  for (let i = chars.length - 1; i > 0; i--) {
    const j = random(i + 1)
    ;[chars[i], chars[j]] = [chars[j]!, chars[i]!]
  }
  return chars.join('')
}
