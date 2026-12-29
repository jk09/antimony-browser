import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { MenuItemConstructorOptions } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../app/main/features'

/** The page area of a window. */
interface FakeArea {
  window: unknown
  ipc: unknown
  main: boolean
  tabId: () => number
  contents: () => unknown
}
const mocks = vi.hoisted(() => ({
  userData: '',
  clipboard: '',
  menu: [] as MenuItemConstructorOptions[],
  showMessageBox: vi.fn(async (..._args: unknown[]) => ({ response: 0 })),
  hello: vi.fn(async () => 'verified'),
  page: null as unknown,
  appListeners: new Map<string, () => void>(),
  pageEvent: (_event: { type: string; tabId?: number }) => {},
  areas: [] as FakeArea[],
  onArea: (_area: FakeArea) => {},
}))
vi.mock('electron', () => ({
  app: {
    getPath: () => mocks.userData,
    on: (event: string, listener: () => void) => mocks.appListeners.set(event, listener),
  },
  clipboard: {
    readText: async () => mocks.clipboard,
    writeText: async (text: string) => {
      mocks.clipboard = text
    },
    clear: () => {
      mocks.clipboard = ''
    },
  },
  dialog: { showMessageBox: mocks.showMessageBox },
  Menu: {
    buildFromTemplate: (items: MenuItemConstructorOptions[]) => {
      mocks.menu = items
      return { popup: () => {} }
    },
  },
  safeStorage: {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (text: string) => Buffer.from([...text].reverse().join('')),
    decryptString: (data: Buffer) => [...data.toString()].reverse().join(''),
  },
}))
vi.mock('../navigation/main', () => ({
  focusedPageArea: () => mocks.areas.at(-1) ?? null,
  onPageArea: (listener: (area: FakeArea) => void) => {
    mocks.onArea = listener
  },
  pageAreaOf: (contents: unknown) =>
    mocks.areas.find((area) => area.contents() === contents) ?? null,
  onPageEvent: (listener: (event: { type: string; tabId: number }) => void) => {
    mocks.pageEvent = (event) => listener({ tabId: 1, ...event })
  },
}))
vi.mock('./main/hello', () => ({ askWindowsHello: mocks.hello }))
const {
  ATTEMPT_MS,
  ATTEMPT_POLL_MS,
  CLIPBOARD_MS,
  filledPassword,
  HELLO_IDLE_MS,
  OFFER_MS,
  provideAssistantRunning,
  register,
} = await import('./main')
const { channels } = await import('./ipc')

type FakePage = ReturnType<typeof fakePage>
/** Answers each script by its name; `result` answers those not in `answers`. */
function fakePage(url: string) {
  const scripts: string[] = []
  return {
    url,
    scripts,
    result: 'filled' as unknown,
    /** What waiting scripts find, each once. */
    form: null as unknown,
    sent: null as unknown,
    state: { left: true, status: 200, asks: false },
    getURL() {
      return this.url
    },
    focus: vi.fn(),
    isDestroyed: () => false,
    isLoadingMainFrame: () => false,
    async executeJavaScriptInIsolatedWorld(_world: number, [{ code }]: [{ code: string }]) {
      const name = /^\((?:async )?function (\w+)/.exec(code)?.[1]
      if (name === 'watchSubmit') {
        const { sent } = this
        this.sent = null
        return sent
      }
      if (name === 'signInState') return this.state
      if (name === 'signInForm' && code.endsWith('"fill":null})')) {
        const { form } = this
        this.form = null
        return form
      }
      scripts.push(code)
      return this.result
    },
  }
}
const show = (page: FakePage) => {
  mocks.page = page
  return page
}

function setup() {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const send = vi.fn()
  const sessionListeners = new Map<string, (...args: never[]) => void>()
  const fileMenu: MenuItemConstructorOptions[] = []
  const window = { webContents: { focus: vi.fn() }, once: () => {} }
  const ipc = { handle: (channel: string, fn: never) => handlers.set(channel, fn), send }
  register({
    window,
    browsingSession: {
      on: (event: string, listener: () => void) => sessionListeners.set(event, listener),
    },
    ipc,
    everyWindow: ipc,
    fileMenu,
  } as unknown as MainContext)
  const open = (area: FakeArea) => {
    mocks.areas.push(area)
    mocks.onArea(area)
  }
  mocks.areas = []
  open({ window, ipc, main: true, tabId: () => 1, contents: () => mocks.page })
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(...args)
  const save = (overrides = {}) =>
    call(channels.save, {
      url: 'example.com/login',
      username: 'ann',
      password: 'local-pw',
      ...overrides,
    })
  /** Opens File → Fill Login… and returns its labels. */
  const menu = () => {
    ;(fileMenu.find((item) => item.id === 'fill-login')!.click as () => void)()
    return mocks.menu.map((item) => item.label ?? '-')
  }
  const click = async (label: RegExp) => {
    menu()
    const item = mocks.menu.find((candidate) => label.test(candidate.label ?? ''))!
    ;(item.click as () => void)()
    await vi.advanceTimersByTimeAsync(1)
  }
  return { call, click, menu, open, save, send, sessionListeners }
}
const platform = (value: NodeJS.Platform) =>
  vi.spyOn(process, 'platform', 'get').mockReturnValue(value)

beforeEach(() => {
  vi.useFakeTimers()
  mocks.userData = mkdtempSync(join(tmpdir(), 'antimony-passwords-'))
  mocks.page = null
  mocks.clipboard = ''
  platform('linux')
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('filling', () => {
  it('offers only the logins that match the page', async () => {
    const { menu, save } = setup()
    await save()
    await save({ url: 'https://other.test', username: 'bob' })
    await save({ url: 'https://www.example.com', username: 'cat' })
    show(fakePage('https://www.example.com/login'))
    expect(menu().slice(0, 3)).toEqual(['ann', 'cat', '-'])
    show(fakePage('http://example.com/login'))
    expect(menu()[0]).toBe('Passwords work on https pages only')
  })

  it('fills the chosen login and marks the page', async () => {
    const { click, save } = setup()
    await save()
    const page = show(fakePage('https://example.com/login'))
    await expect(filledPassword(page as never)).resolves.toEqual({ held: false, shown: false })
    expect(page.scripts).toEqual([])
    await click(/^ann/)
    expect(page.scripts[0]).toContain(
      '({"origin":"https://example.com","username":"ann","password":"local-pw"})',
    )
    page.result = { held: true, shown: false }
    await expect(filledPassword(page as never)).resolves.toEqual({ held: true, shown: false })
    page.executeJavaScriptInIsolatedWorld = async () => Promise.reject(new Error('gone'))
    await expect(filledPassword(page as never)).resolves.toEqual({ held: true, shown: true })
  })

  it('fills nothing if the tab or site changed while Windows Hello was asked', async () => {
    platform('win32')
    const { click, save } = setup()
    await save()
    const page = show(fakePage('https://example.com/login'))
    mocks.hello.mockImplementationOnce(async () => {
      page.url = 'https://evil.test/'
      return 'verified'
    })
    await click(/^ann/)
    expect(page.scripts).toEqual([])
    page.url = 'https://example.com/login'
    await click(/^ann/)
    // Asked once per start of the browser.
    expect(mocks.hello).toHaveBeenCalledTimes(1)
    expect(page.scripts).toHaveLength(1)
  })
})

describe('Windows Hello', () => {
  it('guards logins kept here, again after 5 minutes without use', async () => {
    platform('win32')
    const { call, save } = setup()
    await save()
    const [login] = call(channels.list) as { id: string }[]
    const { id } = login!
    mocks.hello.mockResolvedValueOnce('denied')
    await expect(call(channels.reveal, id)).resolves.toMatchObject({ ok: false })
    await expect(call(channels.reveal, id)).resolves.toEqual({ ok: true, password: 'local-pw' })
    vi.setSystemTime(Date.now() + HELLO_IDLE_MS - 1)
    await call(channels.reveal, id)
    expect(mocks.hello).toHaveBeenCalledTimes(2)
    vi.setSystemTime(Date.now() + HELLO_IDLE_MS)
    await call(channels.reveal, id)
    expect(mocks.hello).toHaveBeenCalledTimes(3)
  })

  it('asks before going on without it', async () => {
    platform('win32')
    const { call, save } = setup()
    await save()
    const [login] = call(channels.list) as { id: string }[]
    mocks.hello.mockResolvedValue('unavailable')
    mocks.showMessageBox.mockResolvedValueOnce({ response: 1 })
    const { id } = login!
    await expect(call(channels.reveal, id)).resolves.toMatchObject({ ok: false })
    mocks.showMessageBox.mockResolvedValueOnce({ response: 0 })
    await expect(call(channels.reveal, id)).resolves.toMatchObject({ ok: true })
  })
})

describe('saving', () => {
  it('saves what is typed in the page only after a choice, and updates a known login', async () => {
    const { call, click } = setup()
    const page = show(fakePage('https://example.com/login'))
    page.result = { username: 'ann', password: 'typed-pw' }
    mocks.showMessageBox.mockResolvedValueOnce({ response: 1 })
    await click(/^Save This/)
    expect(call(channels.list)).toEqual([])
    mocks.showMessageBox.mockResolvedValueOnce({ response: 0 })
    await click(/^Save This/)
    expect(call(channels.list)).toMatchObject([{ username: 'ann', url: 'https://example.com' }])
    await click(/^Save This/)
    expect(mocks.showMessageBox.mock.lastCall![1]).toMatchObject({
      buttons: ['Update', 'Don’t save'],
    })
    expect(call(channels.list)).toHaveLength(1)
    expect(JSON.stringify(mocks.showMessageBox.mock.calls)).not.toContain('typed-pw')
  })

  it('opens a form for the site when nothing is typed', async () => {
    const { click, send } = setup()
    show(fakePage('https://example.com/login')).result = null
    await click(/^Save This/)
    expect(send).toHaveBeenLastCalledWith(channels.open, { url: 'https://example.com' })
  })

  it('stores the site’s origin, no plain-text password, and says what is wrong', async () => {
    const { call, save } = setup()
    expect(save({ url: 'not a site' })).toMatchObject({ ok: false })
    expect(save({ password: '' })).toEqual({ ok: false, error: 'Enter a password.' })
    expect(save()).toEqual({ ok: true })
    expect(call(channels.list)).toMatchObject([{ url: 'https://example.com', name: 'example.com' }])
    const file = readFileSync(join(mocks.userData, 'passwords.json'), 'utf8')
    expect(file).not.toContain('local-pw')
  })
})

describe('a sign-in without a click', () => {
  const signIn = async (page: FakePage, form: unknown) => {
    page.form = form
    mocks.pageEvent({ type: 'loaded' })
    await vi.advanceTimersByTimeAsync(1)
  }
  const form = (username = '', asks = 'password') => ({ asks, username })

  it('fills the login used last on exactly its origin', async () => {
    const { save } = setup()
    await save()
    await vi.advanceTimersByTimeAsync(10)
    await save({ username: 'bob', password: 'bob-pw' })
    const page = show(fakePage('https://example.com/login'))
    await signIn(page, form())
    expect(page.scripts).toHaveLength(1)
    expect(page.scripts[0]).toContain('"fill":{"username":"bob","password":"bob-pw"}')
    page.result = { held: true, shown: false }
    await expect(filledPassword(page as never)).resolves.toEqual({ held: true, shown: false })
    await vi.advanceTimersByTimeAsync(10)
    const other = show(fakePage('https://example.com/login'))
    await signIn(other, form('Ann'))
    expect(other.scripts[0]).toContain('"username":"ann","password":"local-pw"')
    // Used last now.
    const again = show(fakePage('https://example.com/login'))
    await signIn(again, form())
    expect(again.scripts[0]).toContain('"username":"ann"')
    for (const [url, typed] of [
      ['https://www.example.com/', ''],
      ['http://example.com/', ''],
      ['https://example.com/', 'someone else'],
    ] as const) {
      const none = show(fakePage(url))
      await signIn(none, form(typed))
      expect(none.scripts).toEqual([])
    }
  })

  it('gives a page that asks for the username first no password', async () => {
    const { save } = setup()
    await save()
    const page = show(fakePage('https://example.com/login'))
    page.result = 'username'
    await signIn(page, form('', 'username'))
    expect(page.scripts[0]).toContain('"fill":{"username":"ann","password":""}')
  })

  it('asks Windows Hello once, and after a refusal only when a login is chosen', async () => {
    platform('win32')
    const { click, save } = setup()
    await save()
    const page = show(fakePage('https://example.com/login'))
    mocks.hello.mockResolvedValueOnce('denied')
    await signIn(page, form())
    await signIn(page, form())
    expect(mocks.hello).toHaveBeenCalledTimes(1)
    expect(page.scripts).toEqual([])
    await click(/^ann/)
    expect(page.scripts).toHaveLength(1)
    vi.setSystemTime(Date.now() + 10 * HELLO_IDLE_MS)
    await signIn(page, form())
    expect(mocks.hello).toHaveBeenCalledTimes(2)
    expect(page.scripts).toHaveLength(2)
  })

  it('does nothing while the assistant works, or if the page changed meanwhile', async () => {
    platform('win32')
    const { save } = setup()
    await save()
    const page = show(fakePage('https://example.com/login'))
    provideAssistantRunning(() => true)
    await signIn(page, form())
    provideAssistantRunning(() => false)
    expect(mocks.hello).not.toHaveBeenCalled()
    mocks.hello.mockImplementationOnce(async () => {
      page.url = 'https://evil.test/'
      return 'verified'
    })
    await signIn(page, form())
    expect(mocks.hello).toHaveBeenCalledTimes(1)
    expect(page.scripts).toEqual([])
  })
})

describe('the offer to save a login that worked', () => {
  /** Sends a login in a page of example.com, which then looks like `state`. */
  const submit = async (username: string, password: string, state = {}) => {
    const page = show(fakePage('https://example.com/login'))
    Object.assign(page.state, state)
    page.sent = { username, password }
    mocks.pageEvent({ type: 'loaded' })
    await vi.advanceTimersByTimeAsync(3 * ATTEMPT_POLL_MS)
    return page
  }
  const last = (send: ReturnType<typeof vi.fn>) =>
    send.mock.calls.filter(([channel]) => channel === channels.offerChanged).at(-1)?.[1] as {
      id: number
    } | null

  it('offers a new login without sending its password, and stores it only when told to', async () => {
    const { call, send } = setup()
    await submit('ann', 'typed-pw')
    const offer = last(send)!
    expect(offer).toEqual({
      id: offer.id,
      host: 'example.com',
      username: 'ann',
      update: false,
    })
    expect(JSON.stringify(send.mock.calls)).not.toContain('typed-pw')
    expect(call(channels.list)).toEqual([])
    expect(call(channels.answerOffer, offer.id + 1, 'save')).toMatchObject({
      ok: false,
    })
    expect(call(channels.answerOffer, offer.id, 'save')).toEqual({ ok: true })
    expect(call(channels.list)).toMatchObject([{ username: 'ann' }])
    expect(last(send)).toBeNull()
  })

  it('fills and offers in the window of the page, not in the browser window', async () => {
    const { call, open, save, send } = setup()
    await save()
    const page = fakePage('https://example.com/login')
    const own = vi.fn()
    open({
      window: { once: () => {} },
      ipc: { send: own },
      main: false,
      tabId: () => 2,
      contents: () => page,
    })
    page.form = { asks: 'password', username: '' }
    page.sent = { username: 'bob', password: 'typed-pw' }
    mocks.pageEvent({ type: 'loaded', tabId: 2 })
    await vi.advanceTimersByTimeAsync(3 * ATTEMPT_POLL_MS)
    expect(page.scripts.some((script) => script.includes('"password":"local-pw"'))).toBe(true)
    const offer = last(own)!
    expect(offer).toMatchObject({ username: 'bob', update: false })
    expect(last(send)).toBeUndefined()
    expect(call(channels.answerOffer, offer.id, 'save')).toEqual({ ok: true })
    expect(last(own)).toBeNull()
  })

  it('stays quiet about a known login and offers to update a changed password', async () => {
    const { call, save, send } = setup()
    await save()
    await submit('ann', 'local-pw')
    expect(last(send)).toBeUndefined()
    await submit('ann', 'changed-pw')
    expect(last(send)).toMatchObject({ update: true })
    await call(channels.answerOffer, last(send)!.id, 'save')
    const [login] = call(channels.list) as { id: string }[]
    await expect(call(channels.reveal, login!.id)).resolves.toEqual({
      ok: true,
      password: 'changed-pw',
    })
    expect(call(channels.list)).toHaveLength(1)
  })

  it('is not made for a sign-in that failed, and waits for one that takes a while', async () => {
    const { send } = setup()
    await submit('ann', 'wrong', { asks: true })
    await submit('ann', 'wrong', { status: 401 })
    await vi.advanceTimersByTimeAsync(ATTEMPT_MS)
    expect(last(send)).toBeUndefined()
    const page = await submit('ann', 'right', { left: false, asks: true })
    expect(last(send)).toBeUndefined()
    page.state.asks = false
    await vi.advanceTimersByTimeAsync(3 * ATTEMPT_POLL_MS)
    expect(last(send)).toMatchObject({ username: 'ann' })
  })

  it('knows the username from the page before', async () => {
    const { send } = setup()
    const page = await submit('ann', '')
    expect(last(send)).toBeUndefined()
    page.sent = { username: '', password: 'typed-pw' }
    mocks.pageEvent({ type: 'loaded' })
    await vi.advanceTimersByTimeAsync(3 * ATTEMPT_POLL_MS)
    expect(last(send)).toMatchObject({ username: 'ann' })
  })

  it('remembers Never, and drops an offer nobody answers', async () => {
    const { call, send } = setup()
    await submit('ann', 'typed-pw')
    await vi.advanceTimersByTimeAsync(OFFER_MS)
    expect(last(send)).toBeNull()
    await submit('ann', 'typed-pw')
    await call(channels.answerOffer, last(send)!.id, 'never')
    send.mockClear()
    await submit('ann', 'typed-pw')
    expect(last(send)).toBeUndefined()
  })
})

describe('the chrome UI', () => {
  it('gets logins without passwords', async () => {
    const { call, save } = setup()
    await save()
    for (const login of call(channels.list) as object[]) {
      expect(Object.keys(login).sort()).toEqual(['id', 'name', 'url', 'username'])
    }
  })

  it('has its arguments checked, without repeating them', async () => {
    const { call } = setup()
    const long = 'secret'.repeat(1000)
    expect(() => call(channels.save, { url: 'a.test', username: 'ann', password: long })).toThrow(
      /^password must be a string of up to 1000 characters$/,
    )
    expect(() => call(channels.save, 'x')).toThrow('expected')
    expect(() => call(channels.reveal, '--help')).toThrow('id must be')
    expect(() => call(channels.delete, 7)).toThrow('id must be')
  })

  it('copies a password and clears the clipboard after 30 s unless something else is there', async () => {
    const { call, save } = setup()
    await save()
    const [login] = call(channels.list) as { id: string }[]
    const { id } = login!
    await call(channels.copy, id)
    expect(mocks.clipboard).toBe('local-pw')
    await vi.advanceTimersByTimeAsync(CLIPBOARD_MS)
    expect(mocks.clipboard).toBe('')
    await call(channels.copy, id)
    mocks.clipboard = 'mine'
    await vi.advanceTimersByTimeAsync(CLIPBOARD_MS)
    expect(mocks.clipboard).toBe('mine')
    await call(channels.copy, id)
    mocks.appListeners.get('will-quit')!()
    expect(mocks.clipboard).toBe('')
  })
})

it('lets the user choose between a security key’s accounts', async () => {
  const { sessionListeners } = setup()
  const accounts = [
    { credentialId: 'a', name: 'ann' },
    { credentialId: 'b', name: 'bob' },
  ]
  const choose = async (response: number) => {
    mocks.showMessageBox.mockResolvedValueOnce({ response })
    const callback = vi.fn()
    const listener = sessionListeners.get('select-webauthn-account') as unknown as (
      ...args: unknown[]
    ) => void
    listener({ preventDefault: vi.fn() }, { relyingPartyId: 'example.com', accounts }, callback)
    await vi.advanceTimersByTimeAsync(1)
    expect(callback).toHaveBeenCalledTimes(1)
    return callback.mock.calls[0]![0] as unknown
  }
  await expect(choose(1)).resolves.toBe('b')
  await expect(choose(2)).resolves.toBeUndefined()
})
