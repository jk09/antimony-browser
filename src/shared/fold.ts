// Comparing text the way a person types it: without case or accents. Pure.

/**
 * `text` lower-cased and without accents (`Tatranské` → `tatranske`), one character for each of
 * its characters, so a position in the result is the same position in `text`.
 */
export function fold(text: string): string {
  const lower = text.toLowerCase()
  // A few characters lower-case to two (İ); then case is kept rather than positions lost.
  const same = lower.length === text.length ? lower : text
  return same.replace(/[^\p{ASCII}]/gu, (char) => {
    const base = char.normalize('NFD').replace(/\p{M}/gu, '')
    return base.length === char.length ? base : char
  })
}
