// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { filledState, fillLogin, fillNewPassword, readLogin, scriptSource } from './page-scripts'

const origin = location.origin
const login = { origin, username: 'ann', password: 'pw-1' }
const value = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)!.value

beforeEach(() => {
  delete (globalThis as { antimonyFilled?: unknown }).antimonyFilled
})

describe('fillLogin', () => {
  it('fills the username and password of the sign-in form, tells the page, and never submits', () => {
    document.body.innerHTML = `
      <form><input id="q" type="text"></form>
      <form id="f"><input id="code" type="hidden"><input id="u" type="text">
        <input id="p" type="password"><button>Go</button></form>`
    const events: string[] = []
    document.addEventListener('input', (event) => events.push((event.target as Element).id))
    document.addEventListener('submit', () => events.push('submit'))
    expect(fillLogin(login)).toBe('filled')
    expect([value('q'), value('u'), value('p')]).toEqual(['', 'ann', 'pw-1'])
    expect(events).toEqual(['u', 'p'])
  })

  it('gives a page of another origin nothing', () => {
    document.body.innerHTML = '<input id="u"><input id="p" type="password">'
    expect(fillLogin({ ...login, origin: 'https://example.com' })).toBe('wrong-page')
    expect([value('u'), value('p')]).toEqual(['', ''])
  })

  it('fills only the username where that is asked first, never a search box', () => {
    document.body.innerHTML = '<input id="q" type="text"><input id="e" type="email">'
    expect(fillLogin(login)).toBe('username')
    expect([value('q'), value('e')]).toEqual(['', 'ann'])
    document.body.innerHTML = '<input id="q" type="text">'
    expect(fillLogin(login)).toBe('no-field')
    expect(value('q')).toBe('')
  })

  it('prefers the current password on a change-password page', () => {
    document.body.innerHTML = `<form><input id="n" type="password" autocomplete="new-password">
      <input id="c" type="password" autocomplete="current-password"></form>`
    expect(fillLogin(login)).toBe('filled')
    expect([value('n'), value('c')]).toEqual(['', 'pw-1'])
  })
})

describe('new passwords', () => {
  it('fills the new and repeated password, not the current one', () => {
    document.body.innerHTML = `<form><input id="u"><input id="c" type="password">
      <input id="n" type="password"><input id="r" type="password"></form>`
    document.querySelector<HTMLInputElement>('#c')!.value = 'old'
    expect(fillNewPassword({ origin, password: 'new-1' })).toBe('filled')
    expect([value('c'), value('n'), value('r')]).toEqual(['old', 'new-1', 'new-1'])
    expect(fillNewPassword({ origin: 'https://x.test', password: 'x' })).toBe('wrong-page')
  })

  it('reads what was typed, preferring a field marked as the new password', () => {
    document.body.innerHTML = `<form><input id="u" value="ann"><input type="password" value="old">
      <input type="password" autocomplete="new-password" value="new"></form>`
    expect(readLogin({ origin })).toEqual({ username: 'ann', password: 'new' })
    expect(readLogin({ origin: 'https://x.test' })).toBeNull()
    document.body.innerHTML = '<input id="u" value="ann"><input type="password">'
    expect(readLogin({ origin })).toBeNull()
  })
})

it('filledState tells whether a filled password is still there and whether it shows', () => {
  document.body.innerHTML = '<input id="u"><input id="p" type="password">'
  expect(filledState(null)).toEqual({ held: false, shown: false })
  fillLogin(login)
  expect(filledState(null)).toEqual({ held: true, shown: false })
  const field = document.querySelector<HTMLInputElement>('#p')!
  field.type = 'text'
  expect(filledState(null)).toEqual({ held: true, shown: true })
  field.remove()
  expect(filledState(null)).toEqual({ held: false, shown: false })
})

it('scriptSource works without anything outside the scripts', () => {
  document.body.innerHTML = '<input id="u"><input id="p" type="password">'
  const run = (source: string): unknown => (0, eval)(source)
  expect(run(scriptSource(fillLogin, login))).toBe('filled')
  expect(run(scriptSource(readLogin, { origin }))).toEqual({ username: 'ann', password: 'pw-1' })
  expect(run(scriptSource(filledState, null))).toEqual({ held: true, shown: false })
  expect(run(scriptSource(fillNewPassword, { origin, password: 'x' }))).toBe('no-field')
})
