// The breadcrumbs of a stack's tree. Pure: no electron, Node or React imports.
import type { StackRow } from '../ipc'
import { pathOf, walk } from './walk'

/**
 * The indexes of the pages shown as breadcrumbs: from the root over the active page to the end of
 * its branch, the one `leafId` is on (where the user came back from), else the one opened last.
 * Pages that weren't opened from each other (the System stack's) are all shown.
 */
export function trailOf(
  rows: StackRow[],
  activeId: number | null,
  leafId: number | null,
): number[] {
  if (rows.every((row) => row.depth === 0)) return rows.map((_, index) => index)
  const indexOf = (id: number | null) => rows.findIndex((row) => row.id === id)
  const at = Math.max(0, indexOf(activeId))
  return pathOf(rows, walk(rows, at, 'leaf', [indexOf(leafId)]))
}

/**
 * What the trail leaves out at its page `n`: that page as the root of a tree of its own with every
 * branch but the one the trail follows. Only the page itself when there are no others.
 */
export function branchesAt(rows: StackRow[], trail: number[], n: number): StackRow[] {
  const at = trail[n]!
  const { depth } = rows[at]!
  const next = trail[n + 1]
  const kept: StackRow[] = [{ ...rows[at]!, depth: 0, last: true }]
  let lastChild = -1
  for (let index = at + 1; index < rows.length && rows[index]!.depth > depth; index++) {
    if (index === next) {
      while (index + 1 < rows.length && rows[index + 1]!.depth > depth + 1) index++
      continue
    }
    const row = rows[index]!
    if (row.depth === depth + 1) lastChild = kept.length
    kept.push({ ...row, depth: row.depth - depth })
  }
  // The trail's own page may have been the last child.
  if (lastChild > 0) kept[lastChild] = { ...kept[lastChild]!, last: true }
  return kept
}
