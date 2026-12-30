import { describe, expect, it } from 'vitest'
import { MIN_WINDOW, tiles, windowsThatFit, withBorder, type Box } from './tiles'

const screens: Box[] = [
  { x: 0, y: 0, width: 1920, height: 1040 },
  { x: -2560, y: 40, width: 2560, height: 1400 },
  { x: 0, y: 0, width: 1366, height: 728 },
  { x: 0, y: 0, width: 1080, height: 1880 },
  { x: 0, y: 0, width: 800, height: 600 },
]
const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

describe('tiles', () => {
  it('covers the screen without overlaps, no window smaller than it can be', () => {
    for (const area of screens) {
      for (let n = 1; n <= windowsThatFit(area); n++) {
        const boxes = tiles(n, area)
        expect(boxes).toHaveLength(n)
        const covered = boxes.reduce((sum, box) => sum + box.width * box.height, 0)
        expect(covered).toBe(area.width * area.height)
        boxes.forEach((box, i) => {
          expect(box.width).toBeGreaterThanOrEqual(MIN_WINDOW.width)
          expect(box.height).toBeGreaterThanOrEqual(MIN_WINDOW.height)
          expect(box.x).toBeGreaterThanOrEqual(area.x)
          expect(box.y).toBeGreaterThanOrEqual(area.y)
          expect(boxes.slice(i + 1).some((other) => overlap(box, other))).toBe(false)
        })
      }
    }
  })

  it('places up to four like snap layouts', () => {
    const [wide, , laptop, portrait] = screens
    const shape = (n: number, area: Box) =>
      tiles(n, area).map((b) => [b.x, b.y, b.width, b.height].join(' '))
    expect(shape(2, wide!)).toEqual(['0 0 960 1040', '960 0 960 1040'])
    expect(shape(3, wide!)).toEqual(['0 0 640 1040', '640 0 640 1040', '1280 0 640 1040'])
    expect(shape(4, wide!)).toEqual([
      '0 0 960 520',
      '960 0 960 520',
      '0 520 960 520',
      '960 520 960 520',
    ])
    expect(shape(3, laptop!)).toEqual(['0 0 683 728', '683 0 683 364', '683 364 683 364'])
    expect(shape(2, portrait!)).toEqual(['0 0 1080 940', '0 940 1080 940'])
  })

  it('opens no more windows than fit', () => {
    expect(windowsThatFit({ width: 1920, height: 1040 })).toBe(12)
    expect(tiles(50, screens[0]!)).toHaveLength(12)
    expect(tiles(0, screens[0]!)).toEqual([])
    expect(tiles(3, { x: 0, y: 0, width: 300, height: 200 })).toHaveLength(1)
  })

  it('adds the invisible border to the sides and the bottom', () => {
    expect(withBorder({ x: 960, y: 0, width: 960, height: 520 }, 7)).toEqual({
      x: 953,
      y: 0,
      width: 974,
      height: 527,
    })
  })
})
