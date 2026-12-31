import { describe, expect, it } from 'vitest'
import { isSearchPage, searchedFor } from './search-page'

describe('search pages', () => {
  it('are the start and results pages of search engines, and the way out of them', () => {
    for (const url of [
      'https://www.bing.com/',
      'https://www.bing.com/search?q=a',
      'https://www.bing.com/ck/a?u=x',
      'https://www.google.com/search?q=a',
      'https://google.co.uk/url?q=x',
      'https://www.google.sk/',
      'https://duckduckgo.com/?q=a',
      'https://search.brave.com/search?q=a',
    ]) {
      expect(isSearchPage(url), url).toBe(true)
    }
  })

  it('are not what else those have, nor another site’s own search', () => {
    for (const url of [
      'https://www.google.com/maps/place/x',
      'https://mail.google.com/mail',
      'https://www.bing.com/maps?q=a',
      'https://github.com/search?q=a',
      'https://notgoogle.com/search?q=a',
      'about:blank',
    ]) {
      expect(isSearchPage(url), url).toBe(false)
    }
  })

  it('are the home page’s site’s too, when it is searched', () => {
    const home = 'https://searx.example/'
    expect(isSearchPage('https://searx.example/results?q=a', home)).toBe(true)
    expect(isSearchPage('https://searx.example/about', home)).toBe(false)
    expect(isSearchPage('https://searx.example/?p=12', home)).toBe(false)
    expect(isSearchPage('https://other.example/?q=a', home)).toBe(false)
  })

  it('tell what they look for', () => {
    expect(searchedFor('https://www.bing.com/search?q=three+body%20problem')).toBe(
      'three body problem',
    )
    expect(searchedFor('https://search.yahoo.com/search?p=a')).toBe('a')
    expect(searchedFor('https://www.bing.com/')).toBe('')
  })
})
