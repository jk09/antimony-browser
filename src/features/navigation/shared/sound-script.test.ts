// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { playersState } from './sound-script'

const add = (state: object, to: ParentNode & Node = document.body) => {
  const player = to.appendChild(document.createElement('video'))
  const playing = { paused: false, ended: false, muted: false, volume: 1, readyState: 4 }
  for (const [name, value] of Object.entries({
    ...playing,
    webkitAudioDecodedByteCount: 9,
    ...state,
  })) {
    Object.defineProperty(player, name, { value })
  }
}
afterEach(() => document.body.replaceChildren())

describe('playersState', () => {
  it('tells sound from silent playing', () => {
    expect(playersState({})).toBe('idle')
    add({ paused: true })
    expect(playersState({})).toBe('idle')
    for (const silent of [{ muted: true }, { volume: 0 }, { webkitAudioDecodedByteCount: 0 }]) {
      add(silent)
      expect(playersState({})).toBe('playing')
    }
    add({})
    expect(playersState({})).toBe('sounding')
  })

  it('finds players inside custom elements', () => {
    const host = document.body.appendChild(document.createElement('my-player'))
    add({}, host.attachShadow({ mode: 'open' }))
    expect(playersState({})).toBe('sounding')
  })
})
