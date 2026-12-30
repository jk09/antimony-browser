import { describe, expect, it } from 'vitest'
import { originalUrl, sameDocument, translatedUrl, translationIn } from './translated-url'

describe('translated addresses', () => {
  it('marks an address, keeps its fragment and gives both back', () => {
    for (const url of [
      'https://a.example/x?q=1',
      'https://a.example/x#part',
      'https://a.example/#/in',
    ]) {
      const marked = translatedUrl(url, 'Brazilian Portuguese')
      expect(translationIn(marked)).toBe('Brazilian Portuguese')
      expect(originalUrl(marked)).toBe(url)
      expect(sameDocument(marked, url)).toBe(true)
      expect(originalUrl(translatedUrl(marked, 'German'))).toBe(url)
    }
    expect(translatedUrl('https://a.example/x#part', 'German')).toBe(
      'https://a.example/x#part&translated=German',
    )
  })

  it('leaves other addresses alone', () => {
    for (const url of [
      'https://a.example/?translated=no',
      'https://a.example/#part',
      'https://a.example/#translated=%',
    ]) {
      expect(translationIn(url)).toBeNull()
      expect(originalUrl(url)).toBe(url)
    }
  })
})
