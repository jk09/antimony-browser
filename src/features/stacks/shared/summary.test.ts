import { describe, expect, it } from 'vitest'
import { titlesSummary } from './summary'

const pages = (...titles: string[]) =>
  titles.map((title, n) => ({ title, url: `https://www.site${n}.example/x` }))

describe('titlesSummary', () => {
  it('names the first pages once each and counts the rest', () => {
    expect(titlesSummary(pages('Mane'))).toBe('Mane')
    expect(titlesSummary(pages('Mane', 'Pride'))).toBe('Mane and Pride')
    expect(titlesSummary(pages('Mane', 'Pride', 'Mane', 'Roar'))).toBe('Mane, Pride and Roar')
    expect(titlesSummary(pages('A', 'B', 'C', 'D', 'E'))).toBe('A, B, C and 2 more')
  })

  it('names a page without a title by its site', () => {
    expect(titlesSummary(pages('', 'B'))).toBe('site0.example and B')
    expect(titlesSummary([{ title: ' ', url: 'about:blank' }])).toBe('about:blank')
  })
})
