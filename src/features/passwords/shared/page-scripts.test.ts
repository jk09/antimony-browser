// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  filledState,
  fillLogin,
  fillNewPassword,
  readLogin,
  scriptSource,
  signInForm,
  signInState,
  watchSubmit,
} from './page-scripts'

const origin = location.origin
const login = { origin, username: 'ann', password: 'pw-1' }
const value = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)!.value

beforeEach(() => {
  for (const key of Object.keys(globalThis)) {
    if (key.startsWith('antimony')) delete (globalThis as Record<string, unknown>)[key]
  }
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

describe('signInForm', () => {
  const fill = { username: 'ann', password: 'pw-1' }
  const wait = () => signInForm({ origin, fill: null }) as Promise<unknown>

  it('fills an empty sign-in form once, also when the user empties it again', async () => {
    document.body.innerHTML = '<form><input id="u"><input id="p" type="password"></form>'
    await expect(wait()).resolves.toEqual({ asks: 'password', username: '' })
    expect(signInForm({ origin: 'https://x.test', fill })).toBe('wrong-page')
    expect(signInForm({ origin, fill: { ...fill, password: '' } })).toBe('no-field')
    expect(value('u')).toBe('')
    expect(signInForm({ origin, fill })).toBe('filled')
    expect([value('u'), value('p')]).toEqual(['ann', 'pw-1'])
    expect(filledState(null)).toEqual({ held: true, shown: false })
    document.querySelector<HTMLInputElement>('#p')!.value = ''
    expect(signInForm({ origin, fill })).toBe('no-field')
  })

  it.each([
    ['typed already', '<input id="u"><input type="password" value="x">'],
    ['sign-up', '<input id="u"><input type="password"><input type="password">'],
    ['new password', '<input id="u"><input type="password" autocomplete="new-password">'],
    ['a code', '<input type="password" autocomplete="one-time-code">'],
    ['a decoy', '<div aria-hidden="true"><input type="password"></div>'],
    ['read-only', '<input type="password" readonly>'],
    ['another user', '<input id="u" value="bob"><input type="password">'],
    ['a newsletter', '<input type="email" autocomplete="email">'],
  ])('leaves alone: %s', (_name, html) => {
    document.body.innerHTML = `<form>${html}</form>`
    expect(signInForm({ origin, fill })).toBe('no-field')
  })

  it('waits for a form drawn later, and fills a sign-in of two steps', async () => {
    document.body.innerHTML = '<input id="n" autocomplete="username webauthn">'
    await expect(wait()).resolves.toEqual({ asks: 'username', username: '' })
    expect(signInForm({ origin, fill: { ...fill, password: '' } })).toBe('username')
    expect(value('n')).toBe('ann')
    const next = wait()
    await expect(wait()).resolves.toBeNull()
    document.body.innerHTML =
      '<input type="email" value="ann" readonly hidden><input id="p" type="password">'
    await expect(next).resolves.toEqual({ asks: 'password', username: 'ann' })
    expect(signInForm({ origin, fill })).toBe('filled')
    expect(value('p')).toBe('pw-1')
  })
})

it('signInState tells whether a password is asked for and whether another page loaded', () => {
  document.body.innerHTML = '<input type="password">'
  expect(signInState(null)).toMatchObject({ left: true, asks: true })
  Object.assign(globalThis, { antimonyAttempt: true })
  document.body.innerHTML = '<div aria-hidden="true"><input type="password"></div>'
  expect(signInState(null)).toMatchObject({ left: false, asks: false })
})

it('watchSubmit ignores what a script of the page does', async () => {
  document.body.innerHTML =
    '<form><input id="u" value="ann"><input type="password" value="pw"><button type="button" id="b">Go</button></form>'
  const answered = vi.fn()
  void watchSubmit({ origin }).then(answered)
  document.querySelector<HTMLButtonElement>('#b')!.click()
  document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true }))
  await Promise.resolve()
  expect(answered).not.toHaveBeenCalled()
  await expect(watchSubmit({ origin })).resolves.toBeNull()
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
  expect(run(scriptSource(signInForm, { origin, fill: login }))).toBe('no-field')
  expect(run(scriptSource(signInState, null))).toMatchObject({ asks: true })
  expect(run(scriptSource(watchSubmit, { origin }))).toBeInstanceOf(Promise)
})
