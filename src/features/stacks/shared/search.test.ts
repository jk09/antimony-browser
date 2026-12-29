import { describe, expect, it } from 'vitest'
import {
  matchRanges,
  searchPages,
  urlPrefixLength,
  prepareStacks,
  searchStacks,
  topicExcerpt,
} from './search'

const pages = [
  { title: 'United States Air Force - Wikipedia', url: 'https://en.wikipedia.org/wiki/USAF' },
  { title: 'Lifting body', url: 'https://en.wikipedia.org/wiki/Lifting_body' },
  { title: '', url: 'https://example.com/air' },
]

describe('searchPages', () => {
  it('finds pages by any part of the title or URL, every word required, in order', () => {
    expect(searchPages(pages, 'air')).toEqual([0, 2])
    expect(searchPages(pages, 'FORCE wiki')).toEqual([0])
    expect(searchPages(pages, 'wiki body')).toEqual([1])
    expect(searchPages(pages, 'example')).toEqual([2])
    expect(searchPages(pages, 'zebra')).toEqual([])
  })

  it('skips the scheme and www. of URLs', () => {
    expect(searchPages(pages, 'https')).toEqual([])
    expect(searchPages(pages, 'en.wiki')).toEqual([0, 1])
    expect(urlPrefixLength('https://www.example.com/')).toBe('https://www.'.length)
    expect(urlPrefixLength('about:blank')).toBe('about:'.length)
  })

  it('matches nothing for an empty query', () => {
    expect(searchPages(pages, '  ')).toEqual([])
  })
})

describe('matchRanges', () => {
  it('returns sorted, merged ranges of every word', () => {
    expect(matchRanges('Air Force air', 'air')).toEqual([
      [0, 3],
      [10, 13],
    ])
    expect(matchRanges('Lifting body', 'body lift ifti')).toEqual([
      [0, 5],
      [8, 12],
    ])
    expect(matchRanges('Lifting', '')).toEqual([])
  })
})

describe('searching all stacks', () => {
  const page = (id: number, title: string, topics = '') => ({
    id,
    title,
    url: `https://site.example/${id}`,
    topics,
  })
  const stacks = prepareStacks([
    {
      id: 'a',
      name: 'posters',
      rootTitle: 'Shop',
      pages: [page(1, 'Lhotse', 'Climbing · Tatranské chaty')],
    },
    {
      id: 'b',
      name: 'trips',
      rootTitle: 'Trips',
      pages: [page(1, 'Hotels'), page(2, 'Climbing gear')],
    },
    { id: 'c', name: 'climbing', rootTitle: 'Blog', pages: [page(1, 'Blog')] },
  ])

  it('ranks names before titles before topics, and says which pages matched', () => {
    expect(searchStacks(stacks, 'climb')).toEqual([
      { id: 'c', pages: [] },
      { id: 'b', pages: [{ id: 2, byTopic: false }] },
      { id: 'a', pages: [{ id: 1, byTopic: true }] },
    ])
    expect(searchStacks(stacks, '  ')).toEqual([])
  })

  it('matches parts of words without accents, and words split between a stack and its page', () => {
    expect(searchStacks(stacks, 'TRANSKE').map((hit) => hit.id)).toEqual(['a'])
    expect(searchStacks(stacks, 'poster lhot')).toEqual([
      { id: 'a', pages: [{ id: 1, byTopic: false }] },
    ])
    expect(searchStacks(stacks, 'hotels gear')).toEqual([])
  })

  it('stays quick with 50 stacks of 375 pages', () => {
    const many = prepareStacks(
      Array.from({ length: 50 }, (_, n) => ({
        id: `${n}`,
        name: `stack-${n}`,
        rootTitle: '',
        pages: Array.from({ length: 375 }, (_, i) => page(i, `Page ${i}`, 'word '.repeat(150))),
      })),
    )
    const start = performance.now()
    expect(searchStacks(many, 'zebra')).toEqual([])
    // Usually about 10 ms; the limit only catches a different order of magnitude.
    expect(performance.now() - start).toBeLessThan(500)
  })

  it('shows the topics around the match', () => {
    const topics =
      'maps, posters, mountains of Nepal, wall art, hiking routes, gifts, prints and frames'
    expect(topicExcerpt(topics, 'nepal', 30)).toBe('…mountains of Nepal, wall art,…')
    expect(topicExcerpt('Tatranské chaty', 'tatranske')).toBe('Tatranské chaty')
    expect(topicExcerpt(topics, 'zebra')).toBe('')
  })
})
