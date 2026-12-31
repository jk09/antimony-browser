import { describe, expect, it } from 'vitest'
import { MAX_CHANGES, MAX_OPENED, parseChanges, summarize } from './changes'
import { changeKinds, describeChanges, parseChangeKinds } from './definition'
import { parseFile } from './save-file'

const all = [...changeKinds]

describe('what a script may ask to change', () => {
  it('is declared by name', () => {
    expect(parseChangeKinds(undefined)).toEqual([])
    expect(parseChangeKinds('close, open')).toEqual(['open', 'close'])
    expect(describeChanges(['close', 'save-file'])).toEqual(['close tabs and pages', 'save files'])
    expect(() => parseChangeKinds('delete-history')).toThrow('delete-history is unknown')
    expect(() => parseChangeKinds(['close'])).toThrow('changes is a string')
  })

  it('is refused as a whole for one bad entry', () => {
    const close = { do: 'close', tab: '@news' }
    expect(parseChanges([close], all)).toEqual([{ do: 'close', tab: 'news' }])
    for (const [bad, why] of [
      [{ do: 'delete', tab: 'news' }, 'Change 2: do is'],
      [{ do: 'close' }, 'Change 2: tab'],
      [{ do: 'open', url: 'file:///etc/passwd' }, 'Change 2'],
      [{ do: 'open', url: 'javascript:alert(1)' }, 'Change 2'],
      [{ do: 'move', tab: 'news', position: 0 }, 'position'],
      [{ do: 'group', tabs: [], folder: 'A' }, 'tabs is a list'],
      [{ do: 'bookmark', url: 'https://a.example/', note: 'x'.repeat(501) }, 'note'],
      [null, 'not an object'],
    ] as const) {
      expect(() => parseChanges([close, bad], all)).toThrow(why)
    }
    expect(() => parseChanges([close], ['open'])).toThrow("didn't declare close")
    expect(() => parseChanges([], all)).toThrow('list of 1')
    expect(() => parseChanges(Array(MAX_CHANGES + 1).fill(close), all)).toThrow('list of 1')
    const open = { do: 'open', url: 'https://a.example/' }
    expect(() => parseChanges(Array(MAX_OPENED + 1).fill(open), all)).toThrow('At most 20')
  })

  it('is one line of visible text in the question', () => {
    const [change] = parseChanges([{ do: 'rename', tab: 'news', name: 'a\u202e\n\u200bb  c' }], all)
    expect(change).toEqual({ do: 'rename', tab: 'news', name: 'a b c' })
  })

  it('is summed up', () => {
    const url = 'https://a.example/'
    expect(
      summarize(
        parseChanges(
          [
            { do: 'close', tab: 'a' },
            { do: 'close', tab: 'b' },
            { do: 'close', tab: 'c', page: '1' },
            { do: 'open', url },
          ],
          all,
        ),
      ),
    ).toBe('close 2 tabs, close 1 page and open 1 page')
  })
})

describe('a file a script saves', () => {
  const text = (file: Record<string, unknown>) =>
    new TextDecoder('utf-8', { ignoreBOM: true }).decode(parseFile(file).bytes)

  it('is text, rows or a picture, never HTML or SVG', () => {
    expect(text({ name: 'a.md', text: '# A' })).toBe('# A')
    for (const name of ['a.html', 'a.svg', 'a.htm', 'a.exe', 'a.txt.html', 'a']) {
      expect(() => parseFile({ name, text: '<script>' })).toThrow('name ends in')
    }
    expect(() =>
      parseFile({ name: 'a.png', png: `data:image/png;base64,${btoa('<svg>')}` }),
    ).toThrow('not a PNG')
    const png = `data:image/png;base64,${btoa('\x89PNG\r\n\x1a\nrest')}`
    expect(parseFile({ name: 'a.png', png }).bytes).toHaveLength(12)
    expect(() => parseFile({ name: 'a.txt', text: 'x'.repeat(10 * 1024 * 1024 + 1) })).toThrow(
      '10 MB',
    )
  })

  it('has a bare name', () => {
    expect(parseFile({ name: '../../.bashrc.txt', text: '' }).name).toBe('-..-.bashrc.txt')
    expect(parseFile({ name: 'C:\\x\\con.txt', text: '' }).name).toBe('C-x-con.txt')
    expect(parseFile({ name: 'con.TXT', text: '' }).name).toBe('con-.txt')
  })

  it('has no formulas in its cells', () => {
    const rows = [['=HYPERLINK("http://x")', '-5', -5, '+cmd', ' @a', 'a,b', null, true]]
    expect(text({ name: 'a.csv', rows })).toBe(
      `\ufeff"'=HYPERLINK(""http://x"")",-5,-5,'+cmd,' @a,"a,b",,true\r\n`,
    )
    expect(() => parseFile({ name: 'a.csv', rows: [[{}]] })).toThrow('A cell is')
  })
})
