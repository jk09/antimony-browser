import { describe, expect, it } from 'vitest'
import { BADGE_HTML, badgeActionOf, parseBadge } from './badge'

const valid = {
  state: 'ready',
  text: 'Result ready · Ctrl+J',
  action: { kind: 'open', label: 'Show' },
  rect: { x: 10, y: 20, width: 200, height: 26 },
  colors: { bg: '#fff', fg: 'rgb(1, 2, 3)', line: 'red', accent: '#b8381a', error: '#b3261e' },
}

describe('parseBadge', () => {
  it('accepts a badge or null', () => {
    expect(parseBadge(null)).toBeNull()
    expect(parseBadge(valid)).toEqual(valid)
    expect(parseBadge({ ...valid, action: null })?.action).toBeNull()
  })

  it('rejects anything else', () => {
    for (const bad of [
      undefined,
      [],
      { ...valid, state: 'other' },
      { ...valid, text: 'x'.repeat(301) },
      { ...valid, action: { kind: 'navigate', label: 'Go' } },
      { ...valid, rect: { x: -1, y: 0, width: 10, height: 10 } },
      { ...valid, rect: { x: 0, y: 0, width: 0, height: 10 } },
      { ...valid, colors: null },
    ]) {
      expect(() => parseBadge(bad)).toThrow(TypeError)
    }
  })

  it('falls back to the default colour for one it cannot check', () => {
    const parsed = parseBadge({
      ...valid,
      colors: { ...valid.colors, bg: 'url(javascript:x)', fg: 'color-mix(in srgb, red, blue)' },
    })!
    expect(parsed.colors.bg).toBe('#ffffff')
    expect(parsed.colors.fg).toBe('#16181b')
    expect(parsed.colors.line).toBe('red')
  })
})

describe('badgeActionOf', () => {
  it('reads the action a click put in the fragment, and nothing else', () => {
    expect(badgeActionOf('data:text/html,x#3-open')).toBe('open')
    expect(badgeActionOf('data:text/html,x#12-stop')).toBe('stop')
    expect(badgeActionOf('data:text/html,x#3-close')).toBeNull()
    expect(badgeActionOf('data:text/html,x')).toBeNull()
  })
})

it('allows nothing but its own inline style and script', () => {
  expect(BADGE_HTML).toContain("default-src 'none'")
})
