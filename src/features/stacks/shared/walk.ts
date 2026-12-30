// Moving through a stack's rows with the keyboard. Pure: no electron, Node or React imports.
import type { StackRow } from '../ipc'

/** ← to the page it was opened from, → to a page opened from it, Home to the root, End to the leaf. */
export type Step = 'back' | 'forward' | 'root' | 'leaf'

/** The index of the page `rows[at]` was opened from, or -1 for the root. */
function parentOf(rows: StackRow[], at: number): number {
  const depth = rows[at]!.depth
  let index = at - 1
  while (index >= 0 && rows[index]!.depth >= depth) index--
  return index
}

/** The indexes from the root to `at`. */
export function pathOf(rows: StackRow[], at: number): number[] {
  const path: number[] = []
  for (let index = at; index >= 0; index = parentOf(rows, index)) path.unshift(index)
  return path
}

/** Whether `at` is `below` or one of the pages that led to it. */
export const leadsTo = (rows: StackRow[], at: number, below: number): boolean =>
  below >= 0 && pathOf(rows, below).includes(at)

/** The page opened last from `at`, where its guide line goes straight down; -1 at a leaf. */
function latestChild(rows: StackRow[], at: number): number {
  const depth = rows[at]!.depth
  let latest = -1
  for (let index = at + 1; index < rows.length && rows[index]!.depth > depth; index++) {
    if (rows[index]!.depth === depth + 1) latest = index
  }
  return latest
}

/**
 * The index `step` goes to from `at`; `at` itself where there's nothing further. Forward follows
 * the branch of the first of `trails` that lies below `at` (where the user came back from, then
 * the current page), else the page opened last.
 */
export function walk(rows: StackRow[], at: number, step: Step, trails: number[]): number {
  if (step === 'root') return 0
  if (step === 'back') return Math.max(0, parentOf(rows, at))
  const forward = (from: number): number => {
    for (const trail of trails) {
      if (trail < 0 || trail === from) continue
      const path = pathOf(rows, trail)
      const index = path.indexOf(from)
      if (index >= 0) return path[index + 1]!
    }
    return latestChild(rows, from)
  }
  let to = at
  for (let next = forward(to); next >= 0; next = forward(to)) {
    to = next
    if (step === 'forward') break
  }
  return to
}
