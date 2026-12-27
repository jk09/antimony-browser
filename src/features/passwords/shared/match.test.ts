import { describe, expect, it } from 'vitest'
import { hostOf, isFillable, matches, siteOf, uriMatch } from './match'

const saved = (uri: string, match: number | null = null) => ({ uri, match })

describe('matches', () => {
  it.each([
    ['https://example.com', 'https://example.com/login', true],
    ['https://example.com', 'https://accounts.example.com/', true],
    ['example.com', 'https://example.com/', true],
    ['example.com:8443/login', 'https://example.com/', true],
    ['https://accounts.example.com', 'https://example.com/', false],
    ['https://example.com', 'https://notexample.com/', false],
    ['https://example.com', 'https://example.com.evil.test/', false],
    ['com', 'https://example.com/', false],
    ['http://localhost:3000', 'http://localhost:3000/', true],
    ['http://localhost:3000', 'http://localhost:4000/', false],
    ['http://10.0.0.1', 'https://1.10.0.0.1/', false],
    ['androidapp://com.example', 'https://example.com/', false],
    ['', 'https://example.com/', false],
  ])('%s on %s: %s', (uri, page, expected) => {
    expect(matches(saved(uri), page)).toBe(expected)
  })

  it('respects Bitwarden’s host, exact and never settings and skips the rules it can’t apply', () => {
    const page = 'https://a.example.com/login'
    expect(matches(saved('https://example.com', uriMatch.host), page)).toBe(false)
    expect(matches(saved('https://a.example.com', uriMatch.host), page)).toBe(true)
    expect(matches(saved('https://a.example.com', uriMatch.exact), page)).toBe(false)
    expect(matches(saved('https://a.example.com/login', uriMatch.exact), page)).toBe(true)
    for (const rule of [uriMatch.never, uriMatch.startsWith, uriMatch.regularExpression]) {
      expect(matches(saved('https://a.example.com/login', rule), page)).toBe(false)
    }
  })
})

describe('sites', () => {
  it('fills only on https and on this computer', () => {
    expect(isFillable('https://example.com/')).toBe(true)
    expect(isFillable('http://127.0.0.1:3000/')).toBe(true)
    expect(isFillable('http://localhost/')).toBe(true)
    expect(isFillable('http://example.com/')).toBe(false)
    expect(isFillable('http://localhost.evil.test/')).toBe(false)
    expect(isFillable('file:///etc/passwd')).toBe(false)
    expect(isFillable('')).toBe(false)
  })

  it('saves the origin and shows the host', () => {
    expect(siteOf('example.com/login?next=1')).toBe('https://example.com')
    expect(siteOf('http://localhost:3000/x')).toBe('http://localhost:3000')
    expect(siteOf('javascript:alert(1)')).toBeNull()
    expect(siteOf('not a site')).toBeNull()
    expect(hostOf('http://localhost:3000/x')).toBe('localhost:3000')
  })
})
