import { describe, expect, it } from 'vitest'
import { contrast, type Hex } from '../../../shared/contrast'
import { backgrounds, defaultSettings, fonts } from '../ipc'
import { isViewerKey } from './key'
import { parseSettings, parseUpdate, styleOf } from './settings'

describe('viewer settings', () => {
  it('accepts valid ones and fills in what is missing from the defaults', () => {
    expect(parseSettings({ font: 'mono', background: '#ABCDEF' })).toEqual({
      ...defaultSettings,
      font: 'mono',
      background: '#abcdef',
    })
  })

  it.each<unknown>([
    null,
    [],
    'x',
    { font: 'Arial; color: red' },
    { size: 11 },
    { size: 18.5 },
    { width: 1000 },
    { background: 'red' },
    { background: '#fff' },
    { constructor: 1 },
    { other: 1 },
  ])('refuses %j', (value) => {
    expect(() => parseUpdate(value)).toThrow(TypeError)
  })

  it('has text and links of at least 4.5:1 on every background', () => {
    const steps = ['00', '33', '66', '77', '80', '99', 'cc', 'ff']
    const any = steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => `#${r}${g}${b}`)))
    for (const background of [...backgrounds.map(({ color }) => color), ...any]) {
      const { text, link } = styleOf({ ...defaultSettings, background })
      for (const color of [text, link]) {
        expect(contrast(color as Hex, background as Hex), background).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('has a font stack for every font', () => {
    for (const { id, css } of fonts)
      expect(styleOf({ ...defaultSettings, font: id }).font).toBe(css)
  })
})

describe('isViewerKey', () => {
  const key = { type: 'keyDown', key: 'F9', control: false, meta: false, alt: false, shift: false }
  it('is F9 alone', () => {
    expect(isViewerKey(key)).toBe(true)
    expect(isViewerKey({ ...key, type: 'keyUp' })).toBe(false)
    expect(isViewerKey({ ...key, shift: true })).toBe(false)
    expect(isViewerKey({ ...key, key: 'F8' })).toBe(false)
  })
})
