import { randomInt } from 'node:crypto'
import { join } from 'node:path'
import {
  app,
  clipboard,
  dialog,
  Menu,
  safeStorage,
  type MenuItemConstructorOptions,
  type WebContents,
} from 'electron'
import type { MainContext } from '../../app/main/features'
import { getPage, onPageEvent } from '../navigation/main'
import {
  channels,
  MAX_FIELD,
  MAX_URL,
  type Login,
  type LoginInput,
  type LoginRef,
  type LoginSource,
  type OpenRequest,
  type PasswordsStatus,
  type Result,
  type SaveOffer,
  type Secret,
} from './ipc'
import { bwCommand, createBitwarden } from './main/bitwarden'
import { askWindowsHello } from './main/hello'
import { createLocalStore } from './main/local-store'
import { markFilled, runInPage } from './main/page'
import { generatePassword } from './shared/generate'
import { hostOf, isFillable, matches, siteOf } from './shared/match'
import { fillLogin, fillNewPassword, readLogin, watchSubmit } from './shared/page-scripts'

/** For agent (screenshots) and history (thumbnails, text): does the page hold a filled password? */
export { filledPassword } from './main/page'

/** Windows Hello is asked again after this long without using a login kept on this computer. */
export const HELLO_IDLE_MS = 5 * 60_000
export const CLIPBOARD_MS = 30_000
/** An unanswered offer to save a login is dropped after this long. */
export const OFFER_MS = 5 * 60_000
const MAX_LOGINS_IN_MENU = 20

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function field(value: unknown, name: string, max = MAX_FIELD): string {
  // The value itself stays out of the message: it may be a password.
  if (typeof value !== 'string' || value.length > max) {
    throw new TypeError(`${name} must be a string of up to ${max} characters`)
  }
  return value
}

export function parseRef(value: unknown): LoginRef {
  if (!isRecord(value) || (value['source'] !== 'local' && value['source'] !== 'bitwarden')) {
    throw new TypeError('expected { source, id }')
  }
  const id = field(value['id'], 'id', 100)
  // It becomes an argument of `bw`: an option must not pass as one.
  if (!/^[\w][\w-]*$/.test(id)) throw new TypeError('id must be letters, digits and -')
  return { source: value['source'], id }
}

export function parseInput(value: unknown): LoginInput {
  if (!isRecord(value) || (value['source'] !== 'local' && value['source'] !== 'bitwarden')) {
    throw new TypeError('expected { source, id, url, username, password }')
  }
  return {
    source: value['source'],
    ...(value['id'] !== undefined && {
      id: parseRef({ source: value['source'], id: value['id'] }).id,
    }),
    url: field(value['url'], 'url', MAX_URL),
    username: field(value['username'], 'username'),
    password: field(value['password'], 'password'),
  }
}

const failure = (error: unknown): { ok: false; error: string } => ({
  ok: false,
  error: error instanceof Error ? error.message : 'Something went wrong.',
})

export function register({ window, browsingSession, ipc, fileMenu }: MainContext): void {
  const local = createLocalStore(join(app.getPath('userData'), 'passwords.json'), safeStorage)
  const changed = () => ipc.send(channels.listChanged, null)
  const bitwarden = createBitwarden({
    command: () => bwCommand(process.env),
    onChanged: changed,
  })

  const logins = (): Login[] =>
    [
      ...local.list(),
      ...bitwarden
        .list()
        .map(({ source, id, name, username, url }): Login => ({ source, id, name, username, url })),
    ].sort((a, b) => a.name.localeCompare(b.name) || a.username.localeCompare(b.username))

  const matching = (page: string): Login[] => {
    const vault = new Map(bitwarden.list().map((login) => [login.id, login.uris]))
    return logins().filter((login) =>
      login.source === 'bitwarden'
        ? (vault.get(login.id) ?? []).some((uri) => matches(uri, page))
        : matches({ uri: login.url, match: null }, page),
    )
  }

  let verifiedUntil = 0
  /** Windows Hello before a login kept here is used; true if it may be. */
  const verify = async (): Promise<boolean> => {
    if (process.platform !== 'win32') return true
    if (Date.now() >= verifiedUntil) {
      const answer = await askWindowsHello()
      if (answer === 'denied') return false
      if (answer === 'unavailable') {
        const { response } = await dialog.showMessageBox(window, {
          type: 'warning',
          message: 'Windows Hello isn’t set up. Use the saved password without it?',
          detail:
            'Without Windows Hello, anyone at this computer can use the passwords saved here. Set it up in Windows Settings › Accounts › Sign-in options.',
          buttons: ['Use without Windows Hello', 'Cancel'],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
        })
        if (response !== 0) return false
      }
    }
    verifiedUntil = Date.now() + HELLO_IDLE_MS
    return true
  }

  /** The password, after Windows Hello for one kept here; null if the user declined. */
  const passwordOf = async (ref: LoginRef): Promise<string | null> => {
    if (ref.source === 'bitwarden') return bitwarden.password(ref.id)
    return (await verify()) ? local.password(ref.id) : null
  }

  const tell = (message: string, detail = '') =>
    dialog.showMessageBox(window, { type: 'info', message, detail, buttons: ['OK'], noLink: true })

  /** Runs a menu action; failures are shown, never logged with what caused them. */
  const act = (action: () => Promise<unknown>) => () => {
    action().catch((error: unknown) => void tell(failure(error).error))
  }

  /** The active page if passwords may be used on it. */
  const fillablePage = (): { contents: WebContents; url: string; origin: string } | null => {
    const contents = getPage()?.contents()
    const url = contents?.getURL() ?? ''
    const origin = siteOf(url)
    return contents && origin && isFillable(url) ? { contents, url, origin } : null
  }

  const fill = async (login: Login) => {
    const page = fillablePage()
    if (!page) return
    const password = await passwordOf(login)
    if (password === null) return
    // Asking took a while: the user may have switched tabs or the page may have moved on.
    const now = fillablePage()
    if (now?.contents !== page.contents || now.origin !== page.origin) return
    markFilled(page.contents)
    const result = await runInPage(page.contents, fillLogin, {
      origin: page.origin,
      username: login.username,
      password,
    })
    if (result === 'no-field') {
      await tell('No sign-in field found.', 'Click into the password field and try again.')
      return
    }
    if (result !== 'wrong-page') page.contents.focus()
  }

  /** Where a login of `url` can be kept now; a login with this username there is updated. */
  const placesFor = (url: string, username: string) => {
    const existing = matching(url).filter((login) => login.username === username)
    const sources: LoginSource[] = [
      ...(bitwarden.unlocked() ? (['bitwarden'] as const) : []),
      ...(local.unavailable() ? [] : (['local'] as const)),
    ]
    return sources.map((source) => ({
      source,
      known: existing.find((login) => login.source === source) ?? null,
    }))
  }

  const store = async (
    { source, known }: { source: LoginSource; known: Login | null },
    login: { url: string; username: string; password: string },
  ) => {
    const target = { ...login, ...(known && { id: known.id, url: known.url }) }
    if (source === 'bitwarden') await bitwarden.save(target)
    else local.save(target)
    changed()
  }

  /** Asks where to keep a login of the current page and stores it. */
  const offer = async (url: string, username: string, password: string) => {
    const places = placesFor(url, username)
    if (places.length === 0) {
      await tell(
        'There is nowhere to save this login.',
        `${local.unavailable()} Unlock Bitwarden first.`,
      )
      return
    }
    const labels = { local: 'on this computer', bitwarden: 'in Bitwarden' }
    const { response } = await dialog.showMessageBox(window, {
      type: 'question',
      message: `Save the login for ${hostOf(url)}?`,
      detail: username ? `Username: ${username}` : 'No username was found on the page.',
      buttons: [
        ...places.map(({ source, known }) => `${known ? 'Update' : 'Save'} ${labels[source]}`),
        'Don’t save',
      ],
      defaultId: 0,
      cancelId: places.length,
      noLink: true,
    })
    const place = places[response]
    if (place) await store(place, { url, username, password })
  }

  // A submitted login waits here, in this process only, until the save bar is answered.
  let pending: (SaveOffer & { origin: string; password: string }) | null = null
  let offers = 0
  let offerTimer: ReturnType<typeof setTimeout> | undefined
  const setPending = (next: typeof pending) => {
    clearTimeout(offerTimer)
    if (pending === null && next === null) return
    pending = next
    if (next) offerTimer = setTimeout(() => setPending(null), OFFER_MS)
    const shown: SaveOffer | null = next && {
      id: next.id,
      host: next.host,
      username: next.username,
      places: next.places,
    }
    ipc.send(channels.offerChanged, shown)
  }

  const submitted = async (origin: string, username: string, password: string) => {
    if (local.neverAsk(origin)) return
    for (const login of matching(origin).filter((known) => known.username === username)) {
      try {
        // Compared here only, so Windows Hello isn't asked.
        const known =
          login.source === 'local' ? local.password(login.id) : await bitwarden.password(login.id)
        if (known === password) return
      } catch {
        // Can't be compared (an item Bitwarden guards itself, say): offered as an update.
      }
    }
    const places = placesFor(origin, username).map(({ source, known }) => ({
      source,
      update: known !== null,
    }))
    if (places.length === 0) return
    setPending({ id: ++offers, host: hostOf(origin), username, places, origin, password })
  }

  /** Waits for a login submitted in the active page; asked again after every load. */
  const watch = () => {
    const page = fillablePage()
    if (!page) return
    runInPage(page.contents, watchSubmit, { origin: page.origin })
      .then((typed: unknown) => {
        if (!isRecord(typed)) return
        // A page that stays (sign-in by script, a wrong password) is watched on.
        watch()
        return submitted(
          page.origin,
          field(typed['username'], 'username'),
          field(typed['password'], 'password'),
        )
      })
      // The page went away before anything was submitted.
      .catch(() => {})
  }
  onPageEvent(({ type }) => {
    if (type === 'navigated' || type === 'loaded' || type === 'activated') watch()
  })

  const open = (request: OpenRequest = {}) => {
    window.webContents.focus()
    ipc.send(channels.open, request)
  }

  const saveTyped = async () => {
    const page = fillablePage()
    if (!page) return
    const typed: unknown = await runInPage(page.contents, readLogin, { origin: page.origin })
    if (!isRecord(typed)) {
      // Nothing typed yet: a form for this site.
      open({ url: page.origin })
      return
    }
    await offer(
      page.origin,
      field(typed['username'], 'username'),
      field(typed['password'], 'password'),
    )
  }

  const newPassword = () => generatePassword((max) => randomInt(max))

  const generateInPage = async () => {
    const page = fillablePage()
    if (!page) return
    const password = newPassword()
    markFilled(page.contents)
    const result = await runInPage(page.contents, fillNewPassword, {
      origin: page.origin,
      password,
    })
    if (result === 'wrong-page') return
    if (result === 'no-field') {
      await tell('No empty password field found on this page.')
      return
    }
    const typed: unknown = await runInPage(page.contents, readLogin, { origin: page.origin })
    const username = isRecord(typed) ? field(typed['username'], 'username') : ''
    await offer(page.origin, username, password)
  }

  const showMenu = () => {
    const page = fillablePage()
    const found = page ? matching(page.url) : []
    const sources = { local: 'this computer', bitwarden: 'Bitwarden' }
    // `&` would underline the next letter instead of being shown.
    const plain = (label: string) => label.slice(0, 80).replaceAll('&', '&&')
    const items: MenuItemConstructorOptions[] = found.slice(0, MAX_LOGINS_IN_MENU).map((login) => ({
      label: `${plain(login.username || login.name || 'No username')} — ${sources[login.source]}`,
      click: act(() => fill(login)),
    }))
    if (items.length === 0) {
      const label = page
        ? `No logins for ${plain(hostOf(page.url))}`
        : 'Passwords work on https pages only'
      items.push({ label, enabled: false })
    }
    Menu.buildFromTemplate([
      ...items,
      { type: 'separator' },
      ...(bitwarden.unlocked()
        ? [{ label: 'Lock Bitwarden', click: act(() => bitwarden.lock()) }]
        : [{ label: 'Unlock Bitwarden…', click: () => open() }]),
      { label: 'Generate Password', enabled: page !== null, click: act(generateInPage) },
      { label: 'Save This Login…', enabled: page !== null, click: act(saveTyped) },
      { type: 'separator' },
      { label: 'Manage Passwords…', click: () => open() },
    ]).popup({ window })
  }

  // The security key holds several accounts for the site; without an answer Electron cancels.
  // Windows' own dialog (Windows Hello, passkey managers) asks this itself.
  browsingSession.on('select-webauthn-account', (event, details, callback) => {
    event.preventDefault()
    const accounts = details.accounts.slice(0, MAX_LOGINS_IN_MENU)
    dialog
      .showMessageBox(window, {
        type: 'question',
        message: `Choose a passkey for ${details.relyingPartyId}`,
        buttons: [
          ...accounts.map((account) => account.name || account.displayName || 'Unnamed account'),
          'Cancel',
        ],
        cancelId: accounts.length,
        noLink: true,
      })
      .then(
        ({ response }) => callback(accounts[response]?.credentialId),
        () => callback(),
      )
  })

  let clipboardTimer: ReturnType<typeof setTimeout> | undefined
  let copied: string | null = null
  const clearClipboard = async () => {
    const password = copied
    clearTimeout(clipboardTimer)
    copied = null
    // Something else copied since stays.
    if (password !== null && (await clipboard.readText()) === password) clipboard.clear()
  }

  ipc.handle(channels.menu, showMenu)
  ipc.handle(channels.status, async (): Promise<PasswordsStatus> => {
    const reason = local.unavailable()
    return { local: { available: !reason, reason }, bitwarden: await bitwarden.status() }
  })
  ipc.handle(channels.list, logins)
  ipc.handle(channels.save, async (value): Promise<Result> => {
    const input = parseInput(value)
    try {
      const stored = logins().find(
        (login) => login.source === input.source && login.id === input.id,
      )
      // A Bitwarden address Antimony can't read (an app's) is kept unless it was edited.
      const url = stored && stored.url === input.url ? stored.url : siteOf(input.url)
      if (url === null) return { ok: false, error: 'Enter the site’s web address.' }
      const { id, username, password } = input
      const login = { ...(id !== undefined && { id }), url, username, password }
      if (input.source === 'bitwarden') await bitwarden.save(login)
      else local.save(login)
      changed()
      return { ok: true }
    } catch (error) {
      return failure(error)
    }
  })
  ipc.handle(channels.delete, (id): Result => {
    const ref = parseRef({ source: 'local', id })
    try {
      local.delete(ref.id)
      changed()
      return { ok: true }
    } catch (error) {
      return failure(error)
    }
  })
  const secret = async (ref: LoginRef): Promise<Secret> => {
    try {
      const password = await passwordOf(ref)
      return password === null
        ? { ok: false, error: 'Windows Hello did not confirm it’s you.' }
        : { ok: true, password }
    } catch (error) {
      return failure(error)
    }
  }
  ipc.handle(channels.reveal, (ref) => secret(parseRef(ref)))
  ipc.handle(channels.copy, async (ref): Promise<Result> => {
    const found = await secret(parseRef(ref))
    if (!found.ok) return found
    clearTimeout(clipboardTimer)
    copied = found.password
    await clipboard.writeText(found.password)
    clipboardTimer = setTimeout(() => void clearClipboard().catch(() => {}), CLIPBOARD_MS)
    return { ok: true }
  })
  ipc.handle(channels.generate, newPassword)
  ipc.handle(channels.unlock, async (value): Promise<Result> => {
    const master = field(value, 'the master password')
    if (!master) return { ok: false, error: 'Enter your master password.' }
    try {
      await bitwarden.unlock(master)
      return { ok: true }
    } catch (error) {
      return failure(error)
    }
  })
  ipc.handle(channels.lock, () => bitwarden.lock())
  ipc.handle(channels.answerOffer, async (id, answer): Promise<Result> => {
    if (typeof answer !== 'string' || !['local', 'bitwarden', 'dismiss', 'never'].includes(answer))
      throw new TypeError('answer must be local, bitwarden, dismiss or never')
    const answered = pending
    if (!answered || answered.id !== id) return { ok: false, error: 'This offer is out of date.' }
    try {
      if (answer === 'never') local.setNeverAsk(answered.origin)
      else if (answer !== 'dismiss') {
        const { origin, username, password } = answered
        const place = placesFor(origin, username).find(({ source }) => source === answer)
        if (!place) return { ok: false, error: 'Unlock Bitwarden first.' }
        await store(place, { url: origin, username, password })
      }
      if (pending === answered) setPending(null)
      return { ok: true }
    } catch (error) {
      return failure(error)
    }
  })
  ipc.handle(channels.requestOpen, () => open())

  fileMenu.push(
    {
      id: 'fill-login',
      label: 'Fill Login…',
      accelerator: 'CmdOrCtrl+Shift+L',
      click: showMenu,
    },
    { id: 'passwords', label: 'Passwords…', click: () => open() },
  )

  app.on('will-quit', () => {
    // No time to ask what the clipboard holds now.
    if (copied !== null) clipboard.clear()
    bitwarden.abandon()
    local.flush()
  })
}
