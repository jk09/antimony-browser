import { describe, expect, it } from 'vitest'
import { fold } from './fold'

describe('fold', () => {
  it('drops case and accents and keeps every position', () => {
    expect(fold('Tatranské Chodníky Größe')).toBe('tatranske chodniky große')
    for (const text of ['İstanbul é', 'e\u0301 combining', '日本語 😀 한국어', 'plain']) {
      expect(fold(text)).toHaveLength(text.length)
    }
  })
})
