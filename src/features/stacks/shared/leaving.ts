// The order in which closed pages disappear. Pure: no electron, Node or React imports.
import type { StackRow } from '../ipc'

/** One page's own animation; the same as `stack-row-leave` in styles.css. */
export const LEAVE_MS = 260
const STEP_MS = 160
/** The last page starts to go by then, however many there are. */
const MAX_START_MS = 1200

/**
 * When each page of the branch under `nodeId` starts to disappear, in milliseconds by row id: from
 * the bottom of the tree up, so a page only goes once all pages opened from it have, and the closed
 * page goes last.
 */
export function leavingOrder(rows: StackRow[], nodeId: number): Map<number, number> {
  const start = rows.findIndex((row) => row.id === nodeId)
  if (start < 0) return new Map()
  let end = start + 1
  while (end < rows.length && rows[end]!.depth > rows[start]!.depth) end++
  const step = Math.min(STEP_MS, MAX_START_MS / Math.max(1, end - start - 1))
  return new Map(
    rows
      .slice(start, end)
      .reverse()
      .map((row, n) => [row.id, Math.round(n * step)]),
  )
}
