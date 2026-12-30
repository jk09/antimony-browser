import { describe, expect, it } from 'vitest'
import type { StackRow } from '../ipc'
import { leavingOrder, leavingUnpinned } from './leaving'

const rows = (...depths: number[]): StackRow[] =>
  depths.map((depth, index) => ({ id: index + 1, url: '', title: '', depth, last: true }))

describe('leavingOrder', () => {
  it('starts with the leaves and ends with the closed page, leaving other branches alone', () => {
    // 1 → (2 → (3 → 4, 5), 6)
    const order = [...leavingOrder(rows(0, 1, 2, 3, 2, 1), 2, 2)]
    expect(order.map(([id]) => id)).toEqual([5, 4, 3, 2])
    const starts = order.map(([, at]) => at)
    expect(starts[0]).toBe(0)
    expect(starts).toEqual([...new Set(starts)].sort((a, b) => a - b))
  })

  it('leaves the active page below the closed one, and what was opened from it', () => {
    // 1 → (2 → (3 → 4, 5), 6), 3 active
    const tree = rows(0, 1, 2, 3, 2, 1)
    expect([...leavingOrder(tree, 1, 3).keys()]).toEqual([6, 5, 2, 1])
    expect([...leavingOrder(tree, 2, 3).keys()]).toEqual([5, 2])
    expect([...leavingOrder(tree, 2, 6).keys()]).toEqual([5, 4, 3, 2])
  })

  it('lets the pages that aren’t pinned go from the bottom up', () => {
    const tree = rows(0, 1, 2, 1).map((row) =>
      row.id === 3 ? { ...row, pinned: true as const } : row,
    )
    expect([...leavingUnpinned(tree).keys()]).toEqual([4, 2, 1])
  })

  it('takes no longer for a branch of hundreds of pages', () => {
    const all = rows(...Array.from({ length: 500 }, (_, depth) => depth))
    expect(Math.max(...leavingOrder(all, 1, 1).values())).toBe(1200)
  })

  it('has only the page itself without children, and nothing for an unknown page', () => {
    expect([...leavingOrder(rows(0, 1), 2, 1).keys()]).toEqual([2])
    expect(leavingOrder(rows(0, 1), 9, 1).size).toBe(0)
  })
})
