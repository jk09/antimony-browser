import { describe, expect, it } from 'vitest'
import { addedNeeds, MAX_CODE, parseDefinition, parseNeeds } from './definition'
import { contentPolicy, parseColors, scriptDocument } from './document'
import {
  checkDeclared,
  errorText,
  MAX_REQUESTS,
  parseAddress,
  parsePeriod,
  parseRequests,
} from './requests'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.UTC(2026, 11, 31)
const none = { history: null, bookmarks: false, tabs: false, page: false }

describe('what a script declares', () => {
  it('is read from a comma-separated list', () => {
    expect(parseNeeds('history:7, tabs')).toEqual({ ...none, history: 7, tabs: true })
    expect(parseNeeds('history:all bookmarks page')).toEqual({
      history: 'all',
      bookmarks: true,
      tabs: false,
      page: true,
    })
    expect(parseNeeds('')).toEqual(none)
  })

  it('gets its parameters as strings only', () => {
    const define = (args: unknown) => parseDefinition({ title: 'T', code: 'x', needs: '', args })
    expect(define(undefined).params).toEqual({})
    expect(define({ days: '7' }).params).toEqual({ days: '7' })
    for (const bad of [{ days: 7 }, { 'a b': 'x' }, ['x'], 'x', null]) {
      expect(() => define(bad)).toThrow('args')
    }
  })

  it('says what a new version reads more', () => {
    const more = (before: string, now: string) => addedNeeds(parseNeeds(before), parseNeeds(now))
    expect(more('history:7', 'history:30, tabs')).toEqual([
      'your history (up to 30 days)',
      'your open tabs',
    ])
    expect(more('history:all, page', 'history:366')).toEqual([])
  })

  it('names what is wrong', () => {
    expect(() => parseNeeds('passwords')).toThrow('passwords is unknown')
    for (const bad of ['history', 'history:0', 'history:367', 'history:-1', 'history:7.5']) {
      expect(() => parseNeeds(bad)).toThrow(TypeError)
    }
    expect(() => parseNeeds(['tabs'])).toThrow(TypeError)
    expect(() => parseDefinition({ title: ' ', code: 'x', needs: '' })).toThrow('title')
    expect(() => parseDefinition({ title: 'T', code: ' ', needs: '' })).toThrow('code')
    expect(() =>
      parseDefinition({ title: 'T', code: 'x'.repeat(MAX_CODE + 1), needs: '' }),
    ).toThrow('code')
    expect(parseDefinition({ title: ' A \n b ', code: 'x', needs: '' }).title).toBe('A b')
  })
})

describe('what a sealed page asks for', () => {
  it('is only accepted in the form the bridge has', () => {
    expect(parseRequests([{ id: 1, name: 'done', args: {} }])).toHaveLength(1)
    expect(parseRequests([{ id: 1, name: 'done', args: 'x' }])[0]!.args).toEqual({})
    for (const bad of [
      null,
      {},
      ['done'],
      [{ id: '1); evil(', name: 'done' }],
      [{ id: 1.5, name: 'done' }],
      [{ id: 1 }],
      Array.from({ length: MAX_REQUESTS + 1 }, () => ({ id: 1, name: 'done' })),
    ]) {
      expect(() => parseRequests(bad)).toThrow(TypeError)
    }
  })

  it('stays within the declared period', () => {
    const week = { ...none, history: 7 }
    expect(parsePeriod(week, { days: 3 }, NOW)).toEqual({ from: NOW - 3 * DAY, to: NOW })
    expect(parsePeriod(week, {}, NOW)).toEqual({ from: NOW - 7 * DAY, to: NOW })
    expect(parsePeriod(week, { from: '2026-12-29T00:00:00Z', to: NOW - DAY }, NOW)).toEqual({
      from: NOW - 2 * DAY,
      to: NOW - DAY,
    })
    expect(parsePeriod({ ...none, history: 'all' }, {}, NOW).from).toBe(0)
    expect(() => parsePeriod(week, { days: 8 }, NOW)).toThrow('further back')
    expect(() => parsePeriod(week, { from: 0 }, NOW)).toThrow('further back')
    expect(() => parsePeriod(none, { days: 1 }, NOW)).toThrow("didn't declare")
    for (const bad of [{ days: '3' }, { days: -1 }, { days: NaN }, { from: 'soon' }]) {
      expect(() => parsePeriod(week, bad, NOW)).toThrow(TypeError)
    }
    expect(() => parsePeriod(week, { days: 1, from: NOW }, NOW)).toThrow('either')
    expect(() => parsePeriod(week, { from: NOW, to: NOW - DAY }, NOW)).toThrow('after')
    expect(() => checkDeclared(none, 'tabs')).toThrow('declare tabs')
  })

  it('opens http(s) addresses only', () => {
    expect(parseAddress('https://A.example')).toBe('https://a.example/')
    for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'x', 3, null]) {
      expect(() => parseAddress(bad)).toThrow(TypeError)
    }
    expect(errorText('a\n b')).toBe('a b')
    expect(errorText('x'.repeat(900))).toHaveLength(500)
    expect(errorText({})).toContain('without saying')
  })
})

describe('the document of a sealed page', () => {
  it('holds the code as data, so it can’t end the element it is in', () => {
    const text = `'</script><img src=x>'`
    const html = scriptDocument({ code: text, params: { a: text }, colors: {} })
    expect(html.match(/<\/script>/g)).toHaveLength(1)
    expect(html).not.toContain('<img')
  })

  it('takes over plain colours only', () => {
    const colors = parseColors({
      text: ' #112233 ',
      accent: 'red; } body { background: url(https://a.example)',
      'stack-blue': 'rgb(1, 2, 3)',
      other: '#fff',
    })
    expect(colors).toEqual({ text: '#112233', 'stack-blue': 'rgb(1, 2, 3)' })
    expect(scriptDocument({ code: '', colors })).toContain('--blue: rgb(1, 2, 3);')
    expect(parseColors(null)).toEqual({})
  })

  it('allows nothing from outside and no eval', () => {
    expect(contentPolicy).toContain("default-src 'none'")
    expect(contentPolicy).not.toMatch(/https?:|\*|unsafe-eval|'self'/)
  })
})
