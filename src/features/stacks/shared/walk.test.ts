import { describe, expect, it } from 'vitest'
import type { StackRow } from '../ipc'
import { leadsTo, walk } from './walk'

const row = (id: number, depth: number, last = true): StackRow => ({
  id,
  url: `https://site.example/${id}`,
  title: '',
  depth,
  last,
})
// 0 → 1 → (2 → 3, 4), 0 → 5 → 6
const rows = [
  row(1, 0),
  row(2, 1, false),
  row(3, 2, false),
  row(4, 3),
  row(5, 2),
  row(6, 1),
  row(7, 2),
]

describe('walking through a stack', () => {
  it('goes back to the page a page was opened from, and stays at the root', () => {
    expect(walk(rows, 4, 'back', [])).toBe(1)
    expect(walk(rows, 5, 'back', [])).toBe(0)
    expect(walk(rows, 0, 'back', [])).toBe(0)
  })

  it('goes forward to the page opened last, and stays at a leaf', () => {
    expect(walk(rows, 0, 'forward', [])).toBe(5)
    expect(walk(rows, 1, 'forward', [])).toBe(4)
    expect(walk(rows, 3, 'forward', [3])).toBe(3)
  })

  it('goes forward along the first trail below the page', () => {
    expect(walk(rows, 0, 'forward', [3, 6])).toBe(1)
    expect(walk(rows, 1, 'forward', [3])).toBe(2)
    expect(walk(rows, 5, 'forward', [3, -1])).toBe(6)
  })

  it('goes to the root and to the end of the branch', () => {
    expect(walk(rows, 3, 'root', [])).toBe(0)
    expect(walk(rows, 0, 'leaf', [])).toBe(6)
    expect(walk(rows, 0, 'leaf', [2])).toBe(3)
    expect(walk(rows, 6, 'leaf', [])).toBe(6)
  })

  it('knows which pages led to a page', () => {
    expect(leadsTo(rows, 1, 3)).toBe(true)
    expect(leadsTo(rows, 3, 3)).toBe(true)
    expect(leadsTo(rows, 5, 3)).toBe(false)
    expect(leadsTo(rows, 0, -1)).toBe(false)
  })
})
