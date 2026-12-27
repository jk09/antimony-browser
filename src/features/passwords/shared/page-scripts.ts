/// <reference lib="dom" />
// Fixed scripts run in the page's isolated world. Each is serialized with toString() and called
// with JSON arguments, so it must not reference anything outside its own body.

/** Fields Antimony filled with a password, kept in the isolated world until the page goes away. */
type World = typeof globalThis & {
  antimonyFilled?: HTMLInputElement[]
  antimonyWatching?: boolean
}

export type FillResult = 'filled' | 'username' | 'no-field' | 'wrong-page'

/**
 * Fills the sign-in form, or only the username on a page that asks for it first. The origin is
 * checked in the same step, so a page that navigated meanwhile gets nothing. Never submits.
 */
export function fillLogin(args: {
  origin: string
  username: string
  password: string
}): FillResult {
  if (location.origin !== args.origin) return 'wrong-page'
  const usable = (input: HTMLInputElement) =>
    !input.disabled &&
    !input.readOnly &&
    (typeof input.checkVisibility !== 'function' ||
      input.checkVisibility({ visibilityProperty: true }))
  const hint = (input: HTMLInputElement) => (input.getAttribute('autocomplete') ?? '').toLowerCase()
  const inputs = Array.from(document.querySelectorAll('input')).filter(usable)
  const set = (input: HTMLInputElement, value: string) => {
    input.focus()
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const isName = (input: HTMLInputElement) => ['text', 'email', 'tel'].includes(input.type)
  const saysName = (input: HTMLInputElement) =>
    isName(input) &&
    (/(^|\s)(username|email)(\s|$)/.test(hint(input)) ||
      input.type === 'email' ||
      /user|email|login/i.test(`${input.name} ${input.id}`))

  const passwords = inputs.filter(
    (input) => input.type === 'password' && !/new-password|one-time-code|cc-/.test(hint(input)),
  )
  const password =
    passwords.find((input) => input === document.activeElement) ??
    passwords.find((input) => hint(input).includes('current-password')) ??
    passwords[0]
  if (!password) {
    const name = inputs.find(saysName)
    if (!name || !args.username) return 'no-field'
    set(name, args.username)
    return 'username'
  }
  const before = inputs
    .slice(0, inputs.indexOf(password))
    .filter((input) => isName(input) && input.form === password.form)
  const name = before.find(saysName) ?? before.at(-1)
  if (name && args.username) set(name, args.username)
  const world = globalThis as World
  world.antimonyFilled = [...(world.antimonyFilled ?? []), password]
  set(password, args.password)
  return 'filled'
}

/** Puts a generated password into the page's new-password fields. */
export function fillNewPassword(args: { origin: string; password: string }): FillResult {
  if (location.origin !== args.origin) return 'wrong-page'
  const fields = Array.from(document.querySelectorAll('input')).filter(
    (input) =>
      input.type === 'password' &&
      !input.disabled &&
      !input.readOnly &&
      (typeof input.checkVisibility !== 'function' ||
        input.checkVisibility({ visibilityProperty: true })),
  )
  const marked = fields.filter((input) => input.autocomplete.includes('new-password'))
  // Without the hint, fields the user already typed in (the current password) are left alone.
  const targets = marked.length > 0 ? marked : fields.filter((input) => input.value === '')
  if (targets.length === 0) return 'no-field'
  const world = globalThis as World
  world.antimonyFilled = [...(world.antimonyFilled ?? []), ...targets]
  for (const input of targets) {
    input.focus()
    input.value = args.password
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }
  return 'filled'
}

/** The username and password typed in the page; read only when the user asks to save them. */
export function readLogin(args: { origin: string }): { username: string; password: string } | null {
  if (location.origin !== args.origin) return null
  const inputs = Array.from(document.querySelectorAll('input'))
  const filled = inputs.filter((input) => input.type === 'password' && input.value !== '')
  const password =
    filled.find((input) => input.autocomplete.includes('new-password')) ?? filled.at(0)
  if (!password) return null
  const before = inputs
    .slice(0, inputs.indexOf(password))
    .filter(
      (input) =>
        ['text', 'email', 'tel'].includes(input.type) &&
        input.form === password.form &&
        input.value !== '',
    )
  const name =
    before.find((input) => /(^|\s)(username|email)(\s|$)/.test(input.autocomplete)) ?? before.at(-1)
  return { username: name?.value ?? '', password: password.value }
}

/**
 * Resolves with the username and password of the next submitted form that has one (null for a page
 * already watched). The page needs no preload for this: the answer is the script's own result.
 */
export function watchSubmit(args: {
  origin: string
}): Promise<{ username: string; password: string } | null> {
  const world = globalThis as World
  if (location.origin !== args.origin || world.antimonyWatching) return Promise.resolve(null)
  world.antimonyWatching = true
  return new Promise((resolve) => {
    const submitted = (event: Event) => {
      // A script of the page can't pretend that the user submitted.
      if (!event.isTrusted || !(event.target instanceof HTMLFormElement)) return
      const inputs = Array.from(event.target.elements).filter(
        (element): element is HTMLInputElement => element instanceof HTMLInputElement,
      )
      const filled = inputs.filter((input) => input.type === 'password' && input.value !== '')
      const password =
        filled.find((input) => input.autocomplete.includes('new-password')) ?? filled.at(0)
      if (!password) return
      const before = inputs
        .slice(0, inputs.indexOf(password))
        .filter((input) => ['text', 'email', 'tel'].includes(input.type) && input.value !== '')
      const name =
        before.find((input) => /(^|\s)(username|email)(\s|$)/.test(input.autocomplete)) ??
        before.at(-1)
      removeEventListener('submit', submitted, true)
      world.antimonyWatching = false
      resolve({ username: name?.value ?? '', password: password.value })
    }
    addEventListener('submit', submitted, true)
  })
}

/** `held`: a field still has a password Antimony filled; `shown`: one displays it as text. */
export function filledState(_args: null): { held: boolean; shown: boolean } {
  const fields = ((globalThis as World).antimonyFilled ?? []).filter(
    (input) => input.isConnected && input.value !== '',
  )
  return { held: fields.length > 0, shown: fields.some((input) => input.type !== 'password') }
}

/** JavaScript that calls `script` with `args` (both must be self-contained / JSON). */
export function scriptSource<A>(script: (args: A) => unknown, args: A): string {
  return `(${script.toString()})(${JSON.stringify(args)})`
}
