import { describe, expect, it, vi } from 'vitest'
import { nextZoomFactor, zoomWithWheel } from './zoom'

describe('nextZoomFactor', () => {
  it('steps through the listed factors', () => {
    expect(nextZoomFactor(1, 1)).toBe(1.1)
    expect(nextZoomFactor(1.1, 1)).toBe(1.25)
    expect(nextZoomFactor(1, -1)).toBe(0.9)
    expect(nextZoomFactor(0.67, -1)).toBe(0.5)
  })

  it('stays at the ends', () => {
    expect(nextZoomFactor(3, 1)).toBe(3)
    expect(nextZoomFactor(0.5, -1)).toBe(0.5)
  })

  it('moves from a factor between steps to the next step in that direction', () => {
    expect(nextZoomFactor(1.2, 1)).toBe(1.25)
    expect(nextZoomFactor(1.2, -1)).toBe(1.1)
    expect(nextZoomFactor(0.3, 1)).toBe(0.5)
    expect(nextZoomFactor(0.6667, -1)).toBe(0.5)
  })

  it('resets to 100 %', () => {
    expect(nextZoomFactor(2.5, 0)).toBe(1)
  })
})

describe('zoomWithWheel', () => {
  it('zooms the contents one step per wheel notch and says so', () => {
    let factor = 1
    let turn = (_event: unknown, _direction: 'in' | 'out') => {}
    const contents = {
      on: (event: string, listener: typeof turn) => {
        expect(event).toBe('zoom-changed')
        turn = listener
      },
      getZoomFactor: () => factor,
      setZoomFactor: (value: number) => (factor = value),
    }
    const zoomed = vi.fn()
    zoomWithWheel(contents as never, zoomed)
    turn({}, 'in')
    turn({}, 'in')
    expect(factor).toBe(1.25)
    turn({}, 'out')
    expect(factor).toBe(1.1)
    expect(zoomed).toHaveBeenCalledTimes(3)
  })
})
