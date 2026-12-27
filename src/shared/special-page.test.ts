import { describe, expect, it } from 'vitest'
import { specialPageHint } from './special-page'

describe('specialPageHint', () => {
  it("names the equivalent of another browser's page", () => {
    expect(specialPageHint('chrome://settings/privacy')).toContain('/settings')
    expect(specialPageHint(' Edge://favorites ')).toMatch(/^edge:\/\/ pages .*\/note/)
    expect(specialPageHint('about:blank')).toMatch(/^about: pages .*\/home/)
    expect(specialPageHint('chrome://password-manager/passwords')).toContain('/passwords')
    expect(specialPageHint('chrome://gpu')).toContain('no such page')
    expect(specialPageHint('chrome://')).toContain('no such page')
  })

  it('leaves everything else alone', () => {
    for (const text of [
      'how to open chrome:// pages',
      'https://chrome.com',
      'about.com',
      'about us',
      'about',
      'mailto:a@b.c',
    ]) {
      expect(specialPageHint(text), text).toBeNull()
    }
  })
})
