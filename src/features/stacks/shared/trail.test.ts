import { describe, expect, it } from 'vitest'
import type { StackRow } from '../ipc'
import { guides } from './guides'
import { branchesAt, trailOf } from './trail'

const row = (id: number, depth: number, last = true): StackRow => ({
  id,
  url: `https://site.example/${id}`,
  title: '',
  depth,
  last,
})
// 1 → 2 → (3 → 4, 5), 1 → 6 → 7
const rows = [
  row(1, 0),
  row(2, 1, false),
  row(3, 2, false),
  row(4, 3),
  row(5, 2),
  row(6, 1),
  row(7, 2),
]
const trail = (active: number, leaf: number) =>
  trailOf(rows, active, leaf).map((index) => rows[index]!.id)

describe('the trail of breadcrumbs', () => {
  it('goes from the root over the active page to the end of its branch', () => {
    expect(trail(7, 7)).toEqual([1, 6, 7])
    expect(trail(5, 5)).toEqual([1, 2, 5])
    // The page opened last where nothing else is known.
    expect(trail(1, 1)).toEqual([1, 6, 7])
  })

  it('keeps the branch the user came back from', () => {
    expect(trail(1, 4)).toEqual([1, 2, 3, 4])
    expect(trail(2, 3)).toEqual([1, 2, 3, 4])
    expect(trail(2, 99)).toEqual([1, 2, 5])
  })

  it('shows all pages that weren’t opened from each other, and none of an empty stack', () => {
    expect(trailOf([row(1, 0, false), row(2, 0, false), row(3, 0)], 2, 2)).toEqual([0, 1, 2])
    expect(trailOf([], null, null)).toEqual([])
  })

  it('leaves every other page in the branches of exactly one crumb', () => {
    for (const { id } of rows) {
      const indexes = trailOf(rows, id, id)
      const listed = indexes.flatMap((_, n) => branchesAt(rows, indexes, n).slice(1))
      const all = [...indexes.map((index) => rows[index]!.id), ...listed.map((other) => other.id)]
      expect(all.sort()).toEqual([1, 2, 3, 4, 5, 6, 7])
    }
  })

  it('makes the branches of a crumb a tree of their own', () => {
    const indexes = trailOf(rows, 7, 7)
    const branches = branchesAt(rows, indexes, 0)
    expect(branches.map(({ id, depth, last }) => [id, depth, last])).toEqual([
      [1, 0, true],
      [2, 1, true],
      [3, 2, false],
      [4, 3, true],
      [5, 2, true],
    ])
    // Its last line ends with it, though the trail's own page came after.
    expect(guides(branches).at(-1)!.through).toEqual([])
    expect(branchesAt(rows, indexes, 1)).toHaveLength(1)
  })
})
