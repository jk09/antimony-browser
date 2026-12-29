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
import {
  focusedPageArea,
  onPageArea,
  onPageEvent,
  pageAreaOf,
  type PageAreaView,
} from '../navigation/main'
import {
  channels,
  MAX_FIELD,
  MAX_URL,
  type Login,
  type LoginInput,
  type OpenRequest,
  type PasswordsStatus,
  type Result,
  type SaveOffer,
  type Secret,
} from './ipc'
import { askWindowsHello } from './main/hello'
import { createLocalStore } from './main/local-store'
import { markFilled, runInPage } from './main/page'
import { generatePassword } from './shared/generate'
import { hostOf, isFillable, matches, siteOf } from './shared/match'
import {
  fillLogin,
  fillNewPassword,
  readLogin,
  signInForm,
  signInState,
  watchSubmit,
} from './shared/page-scripts'

/** For agent (screenshots) and history (thumbnails, text): does the page hold a filled password? */
export { filledPassword } from './main/page'

/** Before showing or copying a password, Windows Hello is asked again after this long unused. */
export const HELLO_IDLE_MS = 5 * 60_000
export const CLIPBOARD_MS = 30_000
/** An unanswered offer to save a login is dropped after this long. */
export const OFFER_MS = 5 * 60_000
/** How long and how often to look whether a sign-in worked. */
export const ATTEMPT_MS = 60_000
export const ATTEMPT_POLL_MS = 500
const MAX_LOGINS_IN_MENU = 20

let assistantRuns: (contents: WebContents) => boolean = () => false

/**
 * Whether an assistant is working on a page: nothing is filled there by itself then. Called by the
 * agent feature.
 */
export function provideAssistantRunning(running: (contents: WebContents) => boolean): void {
  assistantRuns = running
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function field(value: unknown, name: string, max = MAX_FIELD): string {
  // The value itself stays out of the message: it may be a password.
  if (typeof value !== 'string' || value.length > max) {
    throw new TypeError(`${name} must be a string of up to ${max} characters`)
  }
  return value
}

export function parseId(value: unknown): string {
  const id = field(value, 'id', 100)
  if (!/^[\w][\w-]*$/.test(id)) throw new TypeError('id must be letters, digits and -')
  return id
}

export function parseInput(value: unknown): LoginInput {
  if (!isRecord(value)) throw new TypeError('expected { id, url, username, password }')
  return {
    ...(value['id'] !== undefined && { id: parseId(value['id']) }),
    url: field(value['url'], 'url', MAX_URL),
    username: field(value['username'], 'username'),
    password: field(value['password'], 'password'),
  }
}

const failure = (error: unknown): { ok: false; error: string } => ({
  ok: false,
  error: error instanceof Error ? error.message : 'Something went wrong.',
})

export function register({
  window,
  browsingSession,
  ipc,
  everyWindow,
  fileMenu,
}: MainContext): void {
  /** The window that is used, which questions belong to. */
  const asking = () => focusedPageArea()?.window ?? window
  const areas = new Set<PageAreaView>()
  onPageArea((area) => {
    areas.add(area)
    area.window.once('closed', () => areas.delete(area))
  })
  const local = createLocalStore(join(app.getPath('userData'), 'passwords.json'), safeStorage)
  const changed = () => ipc.send(channels.listChanged, null)

  const logins = (): Login[] =>
    local
      .list()
      .sort((a, b) => a.name.localeCompare(b.name) || a.username.localeCompare(b.username))
  const matching = (page: string) => logins().filter((login) => matches(login.url, page))

  let verifiedUntil = 0
  /** Windows Hello before a password is used; true if it may be. */
  const verify = async (): Promise<boolean> => {
    if (process.platform !== 'win32') return true
    if (Date.now() >= verifiedUntil) {
      const answer = await askWindowsHello()
      if (answer === 'denied') return false
      if (answer === 'unavailable') {
        const { response } = await dialog.showMessageBox(asking(), {
          type: 'warning',
          message: 'Windows Hello isn’t set up. Use the saved passwords without it?',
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

  /** Filling: Windows Hello once per start of the browser. Declined, only the user's choice asks. */
  let filling: 'not asked' | 'allowed' | 'declined' = 'not asked'
  let answering: Promise<boolean> | null = null
  const mayFill = async (byItself: boolean): Promise<boolean> => {
    if (filling === 'allowed') return true
    if (filling === 'declined' && byItself) return false
    answering ??= verify().finally(() => (answering = null))
    const allowed = await answering
    filling = allowed ? 'allowed' : 'declined'
    return allowed
  }

  const tell = (message: string, detail = '') =>
    dialog.showMessageBox(asking(), {
      type: 'info',
      message,
      detail,
      buttons: ['OK'],
      noLink: true,
    })

  /** Runs a menu action; failures are shown, never logged with what caused them. */
  const act = (action: () => Promise<unknown>) => () => {
    action().catch((error: unknown) => void tell(failure(error).error))
  }

  /** The page a window shows (the one with the focus) if passwords may be used on it. */
  const fillablePage = (
    area: PageAreaView | null = focusedPageArea(),
  ): { contents: WebContents; url: string; origin: string } | null => {
    const contents = area?.contents()
    const url = contents?.getURL() ?? ''
    const origin = siteOf(url)
    return contents && origin && isFillable(url) ? { contents, url, origin } : null
  }

  type FillablePage = NonNullable<ReturnType<typeof fillablePage>>
  /**
   * Whether a window still shows the page: asking takes a while, and the user may have switched tabs
   * or the page may have moved on.
   */
  const stillShown = ({ contents, origin }: FillablePage) =>
    !contents.isDestroyed() && fillablePage(pageAreaOf(contents))?.origin === origin

  const fill = async (login: Login) => {
    const page = fillablePage()
    if (!page) return
    if (!(await mayFill(false))) return
    const password = local.password(login.id)
    if (!stillShown(page)) return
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
    if (result === 'wrong-page') return
    used(page, login)
    page.contents.focus()
  }

  /** The username last given to a page's site, for sign-ins that ask for the password later. */
  const names = new WeakMap<WebContents, { origin: string; username: string }>()
  const nameGiven = ({ contents, origin }: FillablePage) => {
    const given = names.get(contents)
    return given?.origin === origin ? given.username : ''
  }
  const used = ({ contents, origin }: FillablePage, { id, username }: Login) => {
    names.set(contents, { origin, username })
    local.touch(id)
  }

  /** Fills the page's sign-in form without a click as soon as it shows one. */
  const fillByItself = async (page: FillablePage): Promise<void> => {
    if (local.forOrigin(page.origin).length === 0) return
    const form: unknown = await runInPage(page.contents, signInForm, {
      origin: page.origin,
      fill: null,
    })
    if (!isRecord(form) || assistantRuns(page.contents)) return
    const typed = field(form['username'], 'username') || nameGiven(page)
    const same = (login: Login) => login.username.toLowerCase() === typed.toLowerCase()
    // Read again: the form may have shown up long after the page.
    const found = local.forOrigin(page.origin)
    const login = typed ? found.find(same) : found[0]
    if (!login || (form['asks'] === 'username' && !login.username)) return
    if (!(await mayFill(true)) || assistantRuns(page.contents)) return
    if (!stillShown(page)) return
    const password = form['asks'] === 'username' ? '' : local.password(login.id)
    if (password) markFilled(page.contents)
    const result = await runInPage(page.contents, signInForm, {
      origin: page.origin,
      fill: { username: login.username, password },
    })
    if (result !== 'filled' && result !== 'username') return
    used(page, login)
    // The password may be asked for next, in the same page.
    return fillByItself(page)
  }

  /** The saved login of this site with this username. */
  const known = (url: string, username: string) =>
    matching(url).find((login) => login.username === username)

  const store = (login: { url: string; username: string; password: string }) => {
    const saved = known(login.url, login.username)
    local.save({ ...login, ...(saved && { id: saved.id, url: saved.url }) })
    changed()
  }

  /** Asks whether to keep a login of the current page and stores it. */
  const offer = async (url: string, username: string, password: string) => {
    const reason = local.unavailable()
    if (reason) {
      await tell('This login can’t be saved.', reason)
      return
    }
    const { response } = await dialog.showMessageBox(asking(), {
      type: 'question',
      message: `Save the login for ${hostOf(url)}?`,
      detail: username ? `Username: ${username}` : 'No username was found on the page.',
      buttons: [known(url, username) ? 'Update' : 'Save', 'Don’t save'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    })
    if (response === 0) store({ url, username, password })
  }

  // A login that worked waits here, in this process only, until the save bar is answered.
  let pending:
    (SaveOffer & { origin: string; password: string; area: PageAreaView | null }) | null = null
  let offers = 0
  let offerTimer: ReturnType<typeof setTimeout> | undefined
  const setPending = (next: typeof pending) => {
    clearTimeout(offerTimer)
    if (pending === null && next === null) return
    // One offer at a time, in the window of its page.
    if (pending && pending.area !== next?.area) pending.area?.ipc.send(channels.offerChanged, null)
    pending = next
    if (next) offerTimer = setTimeout(() => setPending(null), OFFER_MS)
    const shown: SaveOffer | null = next && {
      id: next.id,
      host: next.host,
      username: next.username,
      update: next.update,
    }
    if (shown) next?.area?.ipc.send(channels.offerChanged, shown)
  }

  /** Offers a login that worked, unless it is saved already. */
  const worked = ({ contents, origin }: FillablePage, username: string, password: string) => {
    if (local.neverAsk(origin) || local.unavailable()) return
    const saved = known(origin, username)
    if (saved) {
      try {
        // Compared here only, so Windows Hello isn't asked.
        if (local.password(saved.id) === password) {
          local.touch(saved.id)
          return
        }
      } catch {
        // Can't be decrypted (copied from another computer, say): offered as an update.
      }
    }
    const update = saved !== undefined
    // A page no window shows any more is offered in the browser window.
    const area = pageAreaOf(contents) ?? [...areas].find(({ main }) => main) ?? null
    setPending({ id: ++offers, host: hostOf(origin), username, update, origin, password, area })
  }

  // The sign-in last sent, in this process only, until it is known whether it worked.
  let attempt: { username: string; password: string } | null = null
  /**
   * A sign-in worked if the page, or the one after it, no longer asks for a password. Seen twice in
   * a row, because a form is often hidden while the site checks the password.
   */
  const follow = async (page: FillablePage, sent: { username: string; password: string }) => {
    const { contents } = page
    attempt = sent
    const wait = (ms: number) => new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))
    let gone = 0
    for (const end = Date.now() + ATTEMPT_MS; Date.now() < end;) {
      await wait(ATTEMPT_POLL_MS)
      if (attempt !== sent) return
      if (contents.isDestroyed()) break
      if (contents.isLoadingMainFrame()) {
        gone = 0
        continue
      }
      // A page on its way out may never answer.
      const state = await Promise.race([
        runInPage(contents, signInState, null).catch(() => null),
        wait(4 * ATTEMPT_POLL_MS),
      ])
      if (attempt !== sent) return
      if (!state) continue
      if (state.left && (state.asks || state.status >= 400)) break
      gone = state.asks ? 0 : gone + 1
      if (gone < 2) continue
      attempt = null
      worked(page, sent.username, sent.password)
      return
    }
    if (attempt === sent) attempt = null
  }

  /** Waits for a login sent in the active page; asked again after every load. */
  const watched = new WeakSet<WebContents>()
  const watch = (page: FillablePage) => {
    watched.add(page.contents)
    runInPage(page.contents, watchSubmit, { origin: page.origin })
      .then((typed: unknown) => {
        if (!isRecord(typed)) return
        // A page that stays (sign-in by script, a wrong password) is watched on.
        watch(page)
        const username = field(typed['username'], 'username')
        const password = field(typed['password'], 'password')
        if (!password) {
          names.set(page.contents, { origin: page.origin, username })
          return
        }
        return follow(page, { username: username || nameGiven(page), password })
      })
      // The page went away before anything was sent.
      .catch(() => {})
  }
  onPageEvent(({ type, tabId }) => {
    if (['navigated', 'loaded', 'activated', 'attended'].includes(type)) {
      const area = [...areas].find((candidate) => candidate.tabId() === tabId)
      const page = area ? fillablePage(area) : null
      if (!page || (type === 'attended' && watched.has(page.contents))) return
      watch(page)
      // The page went away, or a password can't be decrypted: nothing is filled.
      fillByItself(page).catch(() => {})
    }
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
    // `&` would underline the next letter instead of being shown.
    const plain = (label: string) => label.slice(0, 80).replaceAll('&', '&&')
    const items: MenuItemConstructorOptions[] = found.slice(0, MAX_LOGINS_IN_MENU).map((login) => ({
      label: plain(login.username || `No username (${login.name})`),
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
      { label: 'Generate Password', enabled: page !== null, click: act(generateInPage) },
      { label: 'Save This Login…', enabled: page !== null, click: act(saveTyped) },
      { type: 'separator' },
      { label: 'Manage Passwords…', click: () => open() },
    ]).popup({ window: asking() })
  }

  // The security key holds several accounts for the site; without an answer Electron cancels.
  // Windows' own dialog (Windows Hello, passkey managers) asks this itself.
  browsingSession.on('select-webauthn-account', (event, details, callback) => {
    event.preventDefault()
    const accounts = details.accounts.slice(0, MAX_LOGINS_IN_MENU)
    dialog
      .showMessageBox(asking(), {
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

  ipc.handle(channels.status, (): PasswordsStatus => {
    const reason = local.unavailable()
    return { available: !reason, reason }
  })
  ipc.handle(channels.list, logins)
  ipc.handle(channels.save, (value): Result => {
    const input = parseInput(value)
    try {
      const url = siteOf(input.url)
      if (url === null) return { ok: false, error: 'Enter the site’s web address.' }
      local.save({ ...input, url })
      changed()
      return { ok: true }
    } catch (error) {
      return failure(error)
    }
  })
  ipc.handle(channels.delete, (id): Result => {
    const login = parseId(id)
    try {
      local.delete(login)
      changed()
      return { ok: true }
    } catch (error) {
      return failure(error)
    }
  })
  const secret = async (id: string): Promise<Secret> => {
    try {
      return (await verify())
        ? { ok: true, password: local.password(id) }
        : { ok: false, error: 'Windows Hello did not confirm it’s you.' }
    } catch (error) {
      return failure(error)
    }
  }
  ipc.handle(channels.reveal, (id) => secret(parseId(id)))
  ipc.handle(channels.copy, async (id): Promise<Result> => {
    const found = await secret(parseId(id))
    if (!found.ok) return found
    clearTimeout(clipboardTimer)
    copied = found.password
    await clipboard.writeText(found.password)
    clipboardTimer = setTimeout(() => void clearClipboard().catch(() => {}), CLIPBOARD_MS)
    return { ok: true }
  })
  ipc.handle(channels.generate, newPassword)
  everyWindow.handle(channels.answerOffer, (id, answer): Result => {
    if (typeof answer !== 'string' || !['save', 'dismiss', 'never'].includes(answer)) {
      throw new TypeError('answer must be save, dismiss or never')
    }
    if (!pending || pending.id !== id) return { ok: false, error: 'This offer is out of date.' }
    const { origin, username, password } = pending
    try {
      if (answer === 'never') local.setNeverAsk(origin)
      else if (answer === 'save') store({ url: origin, username, password })
      setPending(null)
      return { ok: true }
    } catch (error) {
      return failure(error)
    }
  })
  // The passwords page opens in the browser window.
  everyWindow.handle(channels.requestOpen, () => open())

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
    local.flush()
  })
}
