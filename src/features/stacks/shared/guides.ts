// The guide lines beside a stack's pages. Pure: no electron, Node or React imports.
import type { StackRow } from '../ipc'

/** How a row's guide lines are drawn; lanes count from 0 at the left. */
export interface Guide {
  /** The lane of the page's dot. */
  lane: number
  /** Lanes whose line passes this row: pages above with branches further down. */
  through: number[]
  /** The line arrives from the lane on the left (a branch), from above, or not at all (the root). */
  from: 'left' | 'above' | null
  /** A line leaves the dot downwards: the page has pages opened from it. */
  down: boolean
}

/**
 * Guide lines for rows in depth-first order. Every page is joined to the page it was opened from.
 * A page's latest child continues its line straight down, so a run of links stays in one lane
 * however long it is; earlier children, and all below them, branch off one lane to the right.
 */
export function guides(rows: StackRow[]): Guide[] {
  /** Per depth on the path to the row: its lane, and whether it is its parent's last child. */
  const lanes: number[] = []
  const lasts: boolean[] = []
  return rows.map((row, index) => {
    const { depth, last } = row
    const lane = depth === 0 ? 0 : lanes[depth - 1]! + (last ? 0 : 1)
    lanes[depth] = lane
    lasts[depth] = last
    const through: number[] = []
    for (let d = 1; d <= depth; d++) if (!lasts[d]) through.push(lanes[d - 1]!)
    return {
      lane,
      through,
      from: depth === 0 ? null : last ? 'above' : 'left',
      down: (rows[index + 1]?.depth ?? 0) > depth,
    }
  })
}
