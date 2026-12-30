import { describe, expect, it } from 'vitest'
import { answerRefs, linkRef, parseAnswer, splitMentions } from './answer'

describe('answerRefs', () => {
  it('finds stacks, open pages and web pages in reading order, each once', () => {
    const text = [
      'Two are open:',
      '- **@howse-peak-search** has 2 pages',
      '- [The Tragedy](@the-tragedy/on-howse-peak), also @the-tragedy/on-howse-peak',
      '',
      '| Page | Where |',
      '|---|---|',
      '| [Howse *Peak*](https://en.wikipedia.org/wiki/Howse_Peak_(Canada)) | `@howse-peak-search` |',
      '',
      '> See https://a.example/x.',
    ].join('\n')
    expect(answerRefs(text)).toEqual([
      { kind: 'stack', stack: 'howse-peak-search' },
      { kind: 'page', stack: 'the-tragedy', ref: 'on-howse-peak' },
      {
        kind: 'url',
        url: 'https://en.wikipedia.org/wiki/Howse_Peak_(Canada)',
        title: 'Howse Peak',
      },
      { kind: 'url', url: 'https://a.example/x', title: 'https://a.example/x' },
    ])
  })

  it('ignores code, mail addresses, images and other schemes', () => {
    const text = [
      'Mail me@site.example or `run @a now`.',
      '```',
      '@b https://b.example/',
      '```',
      '![x](https://track.example/p.png) [y](javascript:alert(1)) [z](file:///etc/passwd)',
      '/open @c',
    ].join('\n')
    expect(answerRefs(text)).toEqual([])
  })
})

describe('linkRef', () => {
  it('takes only names and whole http(s) addresses', () => {
    expect(linkRef('@a/b', 'B')).toEqual({ kind: 'page', stack: 'a', ref: 'b' })
    expect(linkRef('https://a.example', '')).toEqual({
      kind: 'url',
      url: 'https://a.example/',
      title: 'https://a.example/',
    })
    for (const href of ['/a', 'data:text/html,x', 'mailto:a@b.example', 'https://a.example/x…']) {
      expect(linkRef(href, 'x')).toBeNull()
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
