// The built-in palettes follow the contrast rules generated themes must meet (WCAG 2.2 AA).
import { describe, expect, it } from 'vitest'
import { contrast, type Hex } from '../../features/appearance/shared/contrast'
import {
  checkTheme,
  colorTokens,
  parseTheme,
  type Theme,
} from '../../features/appearance/shared/theme'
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

describe.each([
  ['light', light],
  ['dark', dark],
] as const)('the built-in %s palette', (scheme, block) => {
  const theme = palette(scheme, block)

  it('passes the contrast rules without repairs', () => {
    expect(checkTheme(theme)?.theme.colors).toEqual(theme.colors)
  })

  it('has field borders of at least 3:1 on every ground', () => {
    for (const ground of ['toolbar-bg', 'panel-bg', 'card-bg', 'field-bg'] as const) {
      const ratio = contrast(theme.colors['field-border'], theme.colors[ground] as Hex)
      expect(ratio, ground).toBeGreaterThanOrEqual(3)
    }
  })
})
