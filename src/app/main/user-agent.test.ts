import { describe, expect, it } from 'vitest'
import { browserUserAgent } from './user-agent'

const agent = (extra: string, electron: string) =>
  `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ${extra}Chrome/152.0.7977.130 ${electron}Safari/537.36`

describe('browserUserAgent', () => {
  it.each(['antimony-browser/0.1.0 ', 'Antimony/0.1.0 ', 'Antimony Browser/1.2.3-beta.1 '])(
    'drops %sand Electron, and keeps the engine version',
    (name) => {
      expect(browserUserAgent(agent(name, 'Electron/44.5.1 '))).toBe(agent('', ''))
    },
  )

  it('leaves a user agent without them alone', () => {
    expect(browserUserAgent(agent('', ''))).toBe(agent('', ''))
  })
})
