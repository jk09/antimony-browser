/// <reference lib="dom" />
// Fixed scripts run in the page's isolated world. Each is serialized with toString() and called
// with JSON arguments, so it must not reference anything outside its own body.

/** Fields Antimony filled with a password, kept in the isolated world until the page goes away. */
type World = typeof globalThis & {
  antimonyFilled?: HTMLInputElement[]
  antimonyWatching?: boolean
  antimonyAwaiting?: boolean
  /** Fields Antimony filled by itself: not again, also after the user emptied one. */
  antimonyDone?: WeakSet<HTMLInputElement>
  /** Fields the user typed a password in, also if the page shows it as text later. */
  antimonySecrets?: WeakSet<HTMLInputElement>
  /** The page saw a sign-in; gone once another page has loaded. */
  antimonyAttempt?: boolean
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
    !input.closest('[aria-hidden="true"]') &&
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

/** A sign-in form Antimony may fill by itself, with the username the page already has, if any. */
export interface SignInForm {
  asks: 'password' | 'username'
  username: string
}

/**
 * Filling without a click. With `fill: null`, resolves once the page shows an empty sign-in form
 * (null if another call already waits). With a login, fills that form now, if it is still there.
 * Leaves alone what the user typed, sign-up and change-password forms, and fields nobody can see.
 */
export function signInForm(args: {
  origin: string
  fill: { username: string; password: string } | null
}): FillResult | Promise<SignInForm | null> {
  const { origin, fill } = args
  if (location.origin !== origin) return fill ? 'wrong-page' : Promise.resolve(null)
  const world = globalThis as World
  const done = (world.antimonyDone ??= new WeakSet())
  const hint = (input: HTMLInputElement) => (input.getAttribute('autocomplete') ?? '').toLowerCase()
  const isName = (input: HTMLInputElement) => ['text', 'email', 'tel'].includes(input.type)
  const marked = (input: HTMLInputElement) => /(^|\s)username(\s|$)/.test(hint(input))
  const usable = (input: HTMLInputElement) =>
    !input.disabled &&
    !input.readOnly &&
    !input.closest('[aria-hidden="true"]') &&
    (typeof input.checkVisibility !== 'function' ||
      (input.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
        input.offsetWidth > 1 &&
        input.offsetHeight > 1))

  const find = () => {
    const all = Array.from(document.querySelectorAll('input'))
    const inputs = all.filter(usable)
    const passwords = inputs.filter(
      (input) => input.type === 'password' && !/one-time-code|cc-/.test(hint(input)),
    )
    const password = passwords.find(
      (input) =>
        input.value === '' &&
        !done.has(input) &&
        !hint(input).includes('new-password') &&
        passwords.filter((other) => other.form === input.form).length === 1,
    )
    if (password) {
      const before = inputs
        .slice(0, inputs.indexOf(password))
        .filter((input) => isName(input) && input.form === password.form)
      const name =
        before.find(
          (input) =>
            marked(input) ||
            input.type === 'email' ||
            /user|email|login/i.test(`${input.name} ${input.id}`),
        ) ?? before.at(-1)
      // The second page of a sign-in often keeps the username in a hidden or read-only field.
      const kept = all.find(
        (input) => (marked(input) || input.type === 'email') && input.value !== '',
      )
      return { password, name, username: (name ? name.value : kept?.value) ?? '' }
    }
    // Asked first, on its own: only where the page says so, never a newsletter's address box.
    if (passwords.length > 0) return null
    const name = inputs.find(
      (input) => isName(input) && marked(input) && input.value === '' && !done.has(input),
    )
    return name ? { password: null, name, username: '' } : null
  }
  const set = (input: HTMLInputElement, value: string) => {
    done.add(input)
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }

  if (fill) {
    const form = find()
    if (!form) return 'no-field'
    if (form.username && form.username.toLowerCase() !== fill.username.toLowerCase()) {
      return 'no-field'
    }
    // Meant for a page that asked only for the username, but a password field came up meanwhile.
    if (form.password && !fill.password) return 'no-field'
    if (form.name && form.name.value === '' && fill.username) set(form.name, fill.username)
    if (!form.password) return 'username'
    world.antimonyFilled = [...(world.antimonyFilled ?? []), form.password]
    set(form.password, fill.password)
    return 'filled'
  }

  if (world.antimonyAwaiting) return Promise.resolve(null)
  world.antimonyAwaiting = true
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const check = () => {
      timer = undefined
      const form = find()
      if (!form) return false
      observer.disconnect()
      world.antimonyAwaiting = false
      resolve({ asks: form.password ? 'password' : 'username', username: form.username })
      return true
    }
    // Forms drawn or shown later, without a page load.
    const observer = new MutationObserver(() => {
      timer ??= setTimeout(check, 150)
    })
    if (!check()) {
      observer.observe(document, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [
          'type',
          'style',
          'class',
          'hidden',
          'disabled',
          'readonly',
          'aria-hidden',
        ],
      })
    }
  })
}

/**
 * Resolves with the next login the user sends in the page: by submitting a form, pressing Enter in
 * a password field or pressing a button (sign-ins by script submit no form). A page that asks only
 * for the username gives an empty password. Null for a page already watched. The page needs no
 * preload for this: the answer is the script's own result.
 */
export function watchSubmit(args: {
  origin: string
}): Promise<{ username: string; password: string } | null> {
  const world = globalThis as World
  if (location.origin !== args.origin || world.antimonyWatching) return Promise.resolve(null)
  world.antimonyWatching = true
  const secrets = (world.antimonySecrets ??= new WeakSet())
  const hint = (input: HTMLInputElement) => (input.getAttribute('autocomplete') ?? '').toLowerCase()
  const isSecret = (input: HTMLInputElement) =>
    (input.type === 'password' ||
      secrets.has(input) ||
      (world.antimonyFilled ?? []).includes(input)) &&
    !/one-time-code|cc-/.test(hint(input))
  const isName = (input: HTMLInputElement) =>
    ['text', 'email', 'tel'].includes(input.type) && !isSecret(input)
  const saysName = (input: HTMLInputElement) =>
    /(^|\s)(username|email)(\s|$)/.test(hint(input)) || input.type === 'email'
  const visible = (input: HTMLInputElement) =>
    typeof input.checkVisibility !== 'function' ||
    input.checkVisibility({ visibilityProperty: true })

  return new Promise((resolve) => {
    const listeners = new AbortController()
    const read = (form: HTMLFormElement | null) => {
      const all = Array.from(document.querySelectorAll('input'))
      const inputs = (form ? all.filter((input) => input.form === form) : all).filter(visible)
      const filled = inputs.filter((input) => isSecret(input) && input.value !== '')
      const password = filled.find((input) => hint(input).includes('new-password')) ?? filled.at(0)
      const before = inputs
        .slice(0, password ? inputs.indexOf(password) : undefined)
        .filter((input) => isName(input) && input.value !== '')
      const name =
        before.find(saysName) ??
        (password
          ? (before.at(-1) ?? all.find((input) => saysName(input) && input.value !== ''))
          : undefined)
      if (!password && !name) return
      listeners.abort()
      world.antimonyWatching = false
      if (password) world.antimonyAttempt = true
      resolve({ username: name?.value ?? '', password: password?.value ?? '' })
    }
    // A script of the page can't pretend that the user did it: only trusted events count.
    const on = <K extends keyof DocumentEventMap>(
      type: K,
      listener: (event: DocumentEventMap[K]) => void,
    ) =>
      document.addEventListener(type, (event) => event.isTrusted && listener(event), {
        capture: true,
        signal: listeners.signal,
      })
    on('input', ({ target }) => {
      if (target instanceof HTMLInputElement && target.type === 'password') secrets.add(target)
    })
    on('submit', ({ target }) => {
      if (target instanceof HTMLFormElement) read(target)
    })
    on('keydown', ({ key, target }) => {
      if (key === 'Enter' && target instanceof HTMLInputElement && isSecret(target)) {
        read(target.form)
      }
    })
    on('click', ({ target }) => {
      const button =
        target instanceof Element
          ? target.closest(
              'button, input[type="submit"], input[type="button"], input[type="image"], [role="button"]',
            )
          : null
      if (button) read(button.closest('form'))
    })
  })
}

/**
 * After a sign-in was sent: whether another page has loaded since (`left`), its HTTP status (0 if
 * unknown), and whether a password is still or again asked for.
 */
export function signInState(_args: null): { left: boolean; status: number; asks: boolean } {
  const [entry] = performance.getEntriesByType?.('navigation') ?? []
  return {
    left: (globalThis as World).antimonyAttempt !== true,
    status: (entry as PerformanceNavigationTiming | undefined)?.responseStatus ?? 0,
    asks: Array.from(document.querySelectorAll('input')).some(
      (input) =>
        input.type === 'password' &&
        !input.closest('[aria-hidden="true"]') &&
        (typeof input.checkVisibility !== 'function' ||
          input.checkVisibility({ visibilityProperty: true, opacityProperty: true })),
    ),
  }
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
