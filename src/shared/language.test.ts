import { describe, expect, it } from 'vitest'
import { languageFor } from './language'

describe('languageFor', () => {
  it('is English for English locales, unset ones and languages without a translation', () => {
    for (const locale of ['en', 'en-GB', 'EN_us', '', 'sk', 'sk-SK', 'constructor']) {
      expect(languageFor(locale), locale).toBe('English')
    }
  })
})
