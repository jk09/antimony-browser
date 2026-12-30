// How windows share a screen (ADR 0044). Pure: no electron, Node or React imports.

export interface Box {
  x: number
  y: number
  width: number
  height: number
}
type Size = Pick<Box, 'width' | 'height'>

/** The smallest a window can be (`chromeUiWindow` in src/app/main/index.ts). */
export const MIN_WINDOW: Size = { width: 480, height: 320 }
/** More would be too many pages loading at once, however large the screen. */
const MAX_WINDOWS = 12
/** From this width on Windows offers three columns side by side. */
const WIDE = 1920
/** Rows and columns are chosen so that windows come closest to this width : height. */
const PREFERRED_RATIO = 1.2

const mostColumns = ({ width }: Size) => Math.max(1, Math.floor(width / MIN_WINDOW.width))
const mostRows = ({ height }: Size) => Math.max(1, Math.floor(height / MIN_WINDOW.height))

/** How many windows a folder opens on a screen: at most 12, without overlapping. */
export const windowsThatFit = (area: Size): number =>
  Math.min(MAX_WINDOWS, mostColumns(area) * mostRows(area))

/** Rows of so many windows each, over the whole area. */
function inRows(rows: number[], area: Box): Box[] {
  const edge = (size: number, parts: number, n: number) => Math.round((size * n) / parts)
  return rows.flatMap((columns, row) => {
    const top = edge(area.height, rows.length, row)
    const height = edge(area.height, rows.length, row + 1) - top
    return Array.from({ length: columns }, (_, column) => {
      const left = edge(area.width, columns, column)
      const width = edge(area.width, columns, column + 1) - left
      return { x: area.x + left, y: area.y + top, width, height }
    })
  })
}

/**
 * Boxes for `count` windows that cover `area` without overlapping, in reading order. Up to four are
 * placed as Windows' snap layouts do. At most `windowsThatFit(area)`.
 */
export function tiles(count: number, area: Box): Box[] {
  const n = Math.min(count, windowsThatFit(area))
  if (n < 1) return []
  const columns = mostColumns(area)
  const rows = mostRows(area)
  const portrait = area.height > area.width
  if (n === 3 && !portrait && columns >= 2 && rows >= 2 && area.width < WIDE) {
    // A half on the left, two quarters on the right.
    const [left, right] = inRows([2], area)
    return [left!, ...inRows([1, 1], right!)]
  }
  if (n === 3 && !portrait && columns >= 3) return inRows([3], area)
  if (n === 4 && columns >= 2 && rows >= 2) return inRows([2, 2], area)

  let best: { rows: number; off: number } | null = null
  for (let r = 1; r <= Math.min(rows, n); r++) {
    const c = Math.ceil(n / r)
    if (c > columns) continue
    const off = Math.abs(Math.log(area.width / c / (area.height / r) / PREFERRED_RATIO))
    if (!best || off < best.off) best = { rows: r, off }
  }
  // Rows that can't be equally full: the last ones have fewer, wider windows.
  const rowCount = best!.rows
  return inRows(
    Array.from(
      { length: rowCount },
      (_, row) => Math.floor(n / rowCount) + (row < n % rowCount ? 1 : 0),
    ),
    area,
  )
}

/** `box` made larger by a window's invisible border, which is on every side but the top. */
export const withBorder = (box: Box, border: number): Box => ({
  x: box.x - border,
  y: box.y,
  width: box.width + 2 * border,
  height: box.height + border,
})
