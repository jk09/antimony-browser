import { describe, expect, it } from 'vitest'
import type { StackRow } from '../ipc'
import { guides } from './guides'

const rows = (...shape: [depth: number, last: boolean][]): StackRow[] =>
  shape.map(([depth, last], id) => ({ id, url: '', title: '', depth, last }))

describe('guides', () => {
  it('keeps a run of links in one lane, however long', () => {
    const chain = guides(
      rows(...Array.from({ length: 100 }, (_, i) => [i, true] as [number, true])),
    )
    expect(new Set(chain.map((guide) => guide.lane))).toEqual(new Set([0]))
    expect(chain[0]).toEqual({ lane: 0, through: [], from: null, down: true })
    expect(chain[50]).toEqual({ lane: 0, through: [], from: 'above', down: true })
    expect(chain[99]).toEqual({ lane: 0, through: [], from: 'above', down: false })
  })

  it('branches earlier children to the right of the line to the latest one', () => {
    // A → B → C; back to B → D; back to A → E.
    const [a, b, c, d, e] = guides(rows([0, true], [1, false], [2, false], [2, true], [1, true]))
    expect(a).toEqual({ lane: 0, through: [], from: null, down: true })
    expect(b).toEqual({ lane: 1, through: [0], from: 'left', down: true })
    expect(c).toEqual({ lane: 2, through: [0, 1], from: 'left', down: false })
    expect(d).toEqual({ lane: 1, through: [0], from: 'above', down: false })
    expect(e).toEqual({ lane: 0, through: [], from: 'above', down: false })
  })
})
