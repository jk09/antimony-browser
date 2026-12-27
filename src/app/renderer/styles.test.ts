// The built-in palettes follow the contrast rules generated themes must meet (WCAG 2.2 AA).
import { describe, expect, it } from 'vitest'
import { contrast, type Hex } from '../../features/appearance/shared/contrast'
import {
  checkTheme,
  colorTokens,
  parseTheme,
  type Theme,
} from '../../features/appearance/shared/theme'
import { stackPalette } from '../../features/appearance/shared/theme'
import css from './styles.css?raw'

const [light = '', dark = ''] = [...css.matchAll(/:root \{([^}]*)\}/g)].map((match) => match[1])

/** A `:root` block's colour tokens as a theme; parseTheme fails when one is missing. */
function palette(scheme: Theme['scheme'], block: string): Theme {
  const values = new Map(
    [...block.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((match) => [match[1], match[2]]),
  )
  const colors = Object.fromEntries(colorTokens.map((token) => [token, values.get(token)]))
  return parseTheme({ name: scheme, rationale: '', scheme, colors })
}

/** `share` of colour `a` over `b`, as CSS color-mix with transparent paints it. */
function mix(a: Hex, b: Hex, share: number): Hex {
  const channel = (hex: Hex, at: number) => parseInt(hex.slice(at, at + 2), 16)
  return `#${[1, 3, 5]
    .map((at) => Math.round(channel(a, at) * share + channel(b, at) * (1 - share)))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`
}

describe('shared control styles', () => {
  it('gives every control the same focus ring and every placeholder the muted colour', () => {
    expect(css).toMatch(/^:focus-visible \{\s+outline: 2px solid var\(--focus\);/m)
    expect(css).toMatch(/^::placeholder \{\s+color: var\(--muted\);/m)
  })
})

describe.each([
  ['light', light],
  ['dark', dark],
] as const)('the built-in %s palette', (scheme, block) => {
  const theme = palette(scheme, block)

  it('passes the contrast rules without repairs', () => {
    expect(checkTheme(theme)?.theme.colors).toEqual(theme.colors)
  })

  it('has field borders of at least 3:1 on every ground', () => {
    for (const ground of ['toolbar-bg', 'panel-bg', 'card-bg', 'field-bg', 'code-bg'] as const) {
      expect(
        contrast(theme.colors['field-border'], theme.colors[ground]),
        ground,
      ).toBeGreaterThanOrEqual(3)
    }
  })

  it('has the stack colours of the themes, readable on every ground and on the current row', () => {
    const { colors } = theme
    for (const [name, color] of Object.entries(stackPalette[scheme])) {
      expect(block).toContain(`--stack-${name}: ${color};`)
      for (const ground of ['toolbar-bg', 'panel-bg', 'card-bg', 'field-bg'] as const) {
        expect(contrast(color, colors[ground]), `${name} on ${ground}`).toBeGreaterThanOrEqual(4.5)
      }
      const row = mix(colors.accent, colors['panel-bg'], 0.18)
      expect(contrast(color, row), `${name} on the current row`).toBeGreaterThanOrEqual(3)
    }
  })

  // `text` carries the active page's address in the focused stacks panel; `muted` is too faint there.
  it.each([
    ['muted', 0.18],
    ['text', 0.3],
  ] as const)('has %s of at least 4.5:1 on an accent tint of %f', (token, share) => {
    const tint = mix(theme.colors.accent, theme.colors['panel-bg'], share)
    expect(contrast(theme.colors[token], tint)).toBeGreaterThanOrEqual(4.5)
  })
})
