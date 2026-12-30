// Checks the viewer's settings and turns them into what the page script applies.
import { contrast, isHex, type Hex } from '../../../shared/contrast'
import { defaultSettings, fonts, SIZE, WIDTH, type ViewerSettings } from '../ipc'

const within = (value: unknown, { min, max }: { min: number; max: number }) =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

const valid: Record<keyof ViewerSettings, (value: unknown) => boolean> = {
  font: (value) => fonts.some((font) => font.id === value),
  size: (value) => within(value, SIZE),
  background: isHex,
  width: (value) => within(value, WIDTH),
}

/** The settings in `value`; throws on unknown names and values out of range. */
export function parseUpdate(value: unknown): Partial<ViewerSettings> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError('Viewer settings must be an object')
  }
  const update: Record<string, unknown> = {}
  for (const [name, setting] of Object.entries(value)) {
    if (!Object.hasOwn(valid, name) || !valid[name as keyof ViewerSettings](setting)) {
      throw new TypeError(`Invalid viewer setting: ${name}`)
    }
    update[name] = name === 'background' ? (setting as string).toLowerCase() : setting
  }
  return update
}

export const parseSettings = (value: unknown): ViewerSettings => ({
  ...defaultSettings,
  ...parseUpdate(value),
})

/** What the page script needs to draw the page. */
export interface ViewerStyle {
  font: string
  size: number
  width: number
  background: string
  text: string
  link: string
  scheme: 'light' | 'dark'
}

const best = (background: Hex, colors: Hex[]) =>
  colors.reduce((a, b) => (contrast(b, background) > contrast(a, background) ? b : a))

/** Text and links readable on any background: at least 4.5:1 (WCAG 2.2 AA). */
export function styleOf({ font, size, width, background }: ViewerSettings): ViewerStyle {
  const ground = background as Hex
  const soft = best(ground, ['#16181b', '#e8eaec'])
  // Softer than black or white where that is easily readable, else the strongest there is.
  const text = contrast(soft, ground) >= 7 ? soft : best(ground, ['#000000', '#ffffff'])
  const link = best(ground, ['#195dcb', '#8ab4f8'])
  return {
    font: fonts.find((candidate) => candidate.id === font)!.css,
    size,
    width,
    background,
    text,
    // Links are underlined too, so they may have the text's colour.
    link: contrast(link, ground) >= 4.5 ? link : text,
    scheme: contrast('#ffffff', ground) > contrast('#000000', ground) ? 'dark' : 'light',
  }
}
