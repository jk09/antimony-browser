// The order in which closed pages disappear. Pure: no electron, Node or React imports.
import type { StackRow } from '../ipc'

/** One page's own animation; the same as `stack-row-leave` in styles.css. */
export const LEAVE_MS = 260
const STEP_MS = 160
/** The last page starts to go by then, however many there are. */
const MAX_START_MS = 1200

/** The end (exclusive) of the branch that starts at row `start`. */
function branchEnd(rows: StackRow[], start: number): number {
  let end = start + 1
  while (end < rows.length && rows[end]!.depth > rows[start]!.depth) end++
  return end
}

/**
 * When each page that closes with `nodeId` starts to disappear, in milliseconds by row id: from the
 * bottom of the tree up, so a page only goes once all pages opened from it have, and the closed page
 * goes last. The active page stays, with the pages opened from it, if it is below the closed one.
 */
export function leavingOrder(
  rows: StackRow[],
  nodeId: number,
  activeId: number | null,
): Map<number, number> {
  const start = rows.findIndex((row) => row.id === nodeId)
  if (start < 0) return new Map()
  const end = branchEnd(rows, start)
  const active = rows.findIndex((row) => row.id === activeId)
  const kept = active > start && active < end ? [active, branchEnd(rows, active)] : [end, end]
  return oneByOne([...rows.slice(start, kept[0]), ...rows.slice(kept[1], end)])
}

/** The same when the pages that aren't pinned close. */
export const leavingUnpinned = (rows: StackRow[]): Map<number, number> =>
  oneByOne(rows.filter((row) => !row.pinned))

/** From the last of the closing rows, which are in tree order, up to the first. */
function oneByOne(closing: StackRow[]): Map<number, number> {
  const step = Math.min(STEP_MS, MAX_START_MS / Math.max(1, closing.length - 1))
  return new Map(closing.reverse().map((row, n) => [row.id, Math.round(n * step)]))
}
