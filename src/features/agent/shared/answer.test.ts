import { describe, expect, it } from 'vitest'
import { linkRef, parseAnswer, splitMentions } from './answer'

describe('linkRef', () => {
  it('takes only names and whole http(s) addresses', () => {
    expect(linkRef('@a/b')).toEqual({ kind: 'page', stack: 'a', ref: 'b' })
    expect(linkRef('https://a.example')).toEqual({
      kind: 'url',
      url: 'https://a.example/',
    })
    for (const href of [
      'javascript:alert(1)',
      'file:///etc/passwd',
      '/a',
      'data:text/html,x',
      'mailto:a@b.example',
      'https://a.example/x…',
    ]) {
      expect(linkRef(href)).toBeNull()
    }
  })
})

describe('splitMentions', () => {
  it('cuts out names and leaves punctuation', () => {
    expect(splitMentions('In @a, (@b/c). Not a@b or @D')).toEqual([
      'In ',
      { text: '@a', ref: { kind: 'stack', stack: 'a' } },
      ', (',
      { text: '@b/c', ref: { kind: 'page', stack: 'b', ref: 'c' } },
      '). Not a@b or @D',
    ])
  })
})

describe('parseAnswer', () => {
  it('keeps a line that is only a command as it is written', () => {
    const tokens = parseAnswer('Click:\n/note *bread* _x_\nOr /history. A path:\n/etc/hosts')
    expect(tokens.map((token) => [token.type, 'text' in token && token.text])).toEqual([
      ['paragraph', 'Click:'],
      ['command', '/note *bread* _x_'],
      ['paragraph', 'Or /history. A path:\n/etc/hosts'],
    ])
  })
})
