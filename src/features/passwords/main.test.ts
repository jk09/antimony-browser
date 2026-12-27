import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { MenuItemConstructorOptions } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../app/main/features'
import type { Bitwarden, VaultLogin } from './main/bitwarden'

const mocks = vi.hoisted(() => ({
  userData: '',
  clipboard: '',
  menu: [] as MenuItemConstructorOptions[],
  showMessageBox: vi.fn(async (..._args: unknown[]) => ({ response: 0 })),
  hello: vi.fn(async () => 'verified'),
  page: null as unknown,
  appListeners: new Map<string, () => void>(),
  bitwarden: null as unknown,
  pageEvent: (_event: { type: string }) => {},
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
  getPage: () => ({ contents: () => mocks.page }),
  onPageEvent: (listener: (event: { type: string }) => void) => {
    mocks.pageEvent = listener
  },
}))
vi.mock('./main/hello', () => ({ askWindowsHello: mocks.hello }))
vi.mock('./main/bitwarden', async (original) => ({
  ...(await original<typeof import('./main/bitwarden')>()),
  createBitwarden: () => mocks.bitwarden,
}))
const { filledPassword, register, HELLO_IDLE_MS, CLIPBOARD_MS, OFFER_MS } = await import('./main')
const { channels } = await import('./ipc')

type FakePage = ReturnType<typeof fakePage>
function fakePage(url: string) {
  const scripts: string[] = []
  return {
    url,
    scripts,
    result: 'filled' as unknown,
    getURL() {
      return this.url
    },
    focus: vi.fn(),
    async executeJavaScriptInIsolatedWorld(_world: number, [{ code }]: [{ code: string }]) {
      scripts.push(code)
      return this.result
    },
  }
}
const show = (page: FakePage) => {
  mocks.page = page
  return page
}

let vaultLogins: VaultLogin[]
const vault = {
  unlocked: vi.fn(() => vaultLogins.length > 0),
  status: vi.fn(async () => ({ state: 'locked' as const, email: '' })),
  list: () => vaultLogins,
  unlock: vi.fn(async (_master: string) => {}),
  lock: vi.fn(async () => {}),
  abandon: vi.fn(),
  password: vi.fn(async (_id: string) => 'vault-pw'),
  save: vi.fn(async () => {}),
} satisfies Bitwarden

function setup() {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const send = vi.fn()
  const sessionListeners = new Map<string, (...args: never[]) => void>()
  register({
    window: { webContents: { focus: vi.fn() } },
    browsingSession: {
      on: (event: string, listener: () => void) => sessionListeners.set(event, listener),
    },
    ipc: { handle: (channel: string, fn: never) => handlers.set(channel, fn), send },
    fileMenu: [],
  } as unknown as MainContext)
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(...args)
  const save = (overrides = {}) =>
    call(channels.save, {
      source: 'local',
      url: 'example.com/login',
      username: 'ann',
      password: 'local-pw',
      ...overrides,
    })
  /** Opens the key menu and returns its labels. */
  const menu = () => {
    call(channels.menu)
    return mocks.menu.map((item) => item.label ?? '-')
  }
  const click = async (label: RegExp) => {
    menu()
    const item = mocks.menu.find((candidate) => label.test(candidate.label ?? ''))!
    ;(item.click as () => void)()
    await vi.advanceTimersByTimeAsync(1)
  }
  return { call, click, menu, save, send, sessionListeners }
}
const platform = (value: NodeJS.Platform) =>
  vi.spyOn(process, 'platform', 'get').mockReturnValue(value)

beforeEach(() => {
  vi.useFakeTimers()
  mocks.userData = mkdtempSync(join(tmpdir(), 'antimony-passwords-'))
  mocks.bitwarden = vault
  mocks.page = null
  mocks.clipboard = ''
  vaultLogins = []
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
    vaultLogins = [
      {
        source: 'bitwarden',
        id: 'v1',
        name: 'Example',
        username: 'cat',
        url: 'https://nowhere.test',
        uris: [
          { uri: 'https://nowhere.test', match: null },
          { uri: 'https://example.com', match: null },
        ],
      },
    ]
    show(fakePage('https://www.example.com/login'))
    expect(menu().slice(0, 3)).toEqual(['cat — Bitwarden', 'ann — this computer', '-'])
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
    vi.setSystemTime(Date.now() + HELLO_IDLE_MS)
    mocks.hello.mockImplementationOnce(async () => {
      show(fakePage('https://example.com/login'))
      return 'verified'
    })
    await click(/^ann/)
    expect(mocks.hello).toHaveBeenCalledTimes(2)
    expect(page.scripts).toEqual([])
  })
})

describe('Windows Hello', () => {
  it('guards logins kept here, again after 5 minutes without use', async () => {
    platform('win32')
    const { call, save } = setup()
    await save()
    const [login] = call(channels.list) as { id: string }[]
    const ref = { source: 'local', id: login!.id }
    mocks.hello.mockResolvedValueOnce('denied')
    await expect(call(channels.reveal, ref)).resolves.toMatchObject({ ok: false })
    await expect(call(channels.reveal, ref)).resolves.toEqual({ ok: true, password: 'local-pw' })
    vi.setSystemTime(Date.now() + HELLO_IDLE_MS - 1)
    await call(channels.reveal, ref)
    expect(mocks.hello).toHaveBeenCalledTimes(2)
    vi.setSystemTime(Date.now() + HELLO_IDLE_MS)
    await call(channels.reveal, ref)
    expect(mocks.hello).toHaveBeenCalledTimes(3)
  })

  it('asks before going on without it', async () => {
    platform('win32')
    const { call, save } = setup()
    await save()
    const [login] = call(channels.list) as { id: string }[]
    mocks.hello.mockResolvedValue('unavailable')
    mocks.showMessageBox.mockResolvedValueOnce({ response: 1 })
    const ref = { source: 'local', id: login!.id }
    await expect(call(channels.reveal, ref)).resolves.toMatchObject({ ok: false })
    mocks.showMessageBox.mockResolvedValueOnce({ response: 0 })
    await expect(call(channels.reveal, ref)).resolves.toMatchObject({ ok: true })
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
      buttons: ['Update on this computer', 'Don’t save'],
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
    await expect(save({ url: 'not a site' })).resolves.toMatchObject({ ok: false })
    await expect(save({ password: '' })).resolves.toEqual({ ok: false, error: 'Enter a password.' })
    await expect(save()).resolves.toEqual({ ok: true })
    expect(call(channels.list)).toMatchObject([{ url: 'https://example.com', name: 'example.com' }])
    const file = readFileSync(join(mocks.userData, 'passwords.json'), 'utf8')
    expect(file).not.toContain('local-pw')
  })
})

describe('the offer to save a submitted login', () => {
  /** Submits a login in a page of example.com. */
  const submit = async (username: string, password: string) => {
    const page = show(fakePage('https://example.com/login'))
    const answers: unknown[] = [{ username, password }]
    page.executeJavaScriptInIsolatedWorld = async () => answers.shift() ?? null
    mocks.pageEvent({ type: 'loaded' })
    await vi.advanceTimersByTimeAsync(1)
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
      places: [{ source: 'local', update: false }],
    })
    expect(JSON.stringify(send.mock.calls)).not.toContain('typed-pw')
    expect(call(channels.list)).toEqual([])
    await expect(call(channels.answerOffer, offer.id + 1, 'local')).resolves.toMatchObject({
      ok: false,
    })
    await expect(call(channels.answerOffer, offer.id, 'local')).resolves.toEqual({ ok: true })
    expect(call(channels.list)).toMatchObject([{ username: 'ann' }])
    expect(last(send)).toBeNull()
  })

  it('stays quiet about a known login and offers to update a changed password', async () => {
    const { call, save, send } = setup()
    await save()
    await submit('ann', 'local-pw')
    expect(last(send)).toBeUndefined()
    await submit('ann', 'changed-pw')
    expect(last(send)).toMatchObject({ places: [{ source: 'local', update: true }] })
    await call(channels.answerOffer, last(send)!.id, 'local')
    const [login] = call(channels.list) as { id: string }[]
    await expect(call(channels.reveal, { source: 'local', id: login!.id })).resolves.toEqual({
      ok: true,
      password: 'changed-pw',
    })
    expect(call(channels.list)).toHaveLength(1)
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
  it('gets logins without passwords or match rules', async () => {
    const { call, save } = setup()
    await save()
    vaultLogins = [
      { source: 'bitwarden', id: 'v1', name: 'V', username: 'v', url: 'https://v.test', uris: [] },
    ]
    for (const login of call(channels.list) as object[]) {
      expect(Object.keys(login).sort()).toEqual(['id', 'name', 'source', 'url', 'username'])
    }
  })

  it('has its arguments checked, without repeating them', async () => {
    const { call } = setup()
    const long = 'secret'.repeat(1000)
    await expect(call(channels.unlock, long)).rejects.toThrow(/^the master password must be/)
    await expect(call(channels.unlock, long)).rejects.not.toThrow('secret')
    await expect(call(channels.save, { source: 'cloud' })).rejects.toThrow('expected')
    expect(() => call(channels.reveal, { source: 'bitwarden', id: '--help' })).toThrow('id must be')
    expect(() => call(channels.delete, 7)).toThrow('id must be')
    expect(vault.unlock).not.toHaveBeenCalled()
  })

  it('copies a password and clears the clipboard after 30 s unless something else is there', async () => {
    const { call, save } = setup()
    await save()
    const [login] = call(channels.list) as { id: string }[]
    const ref = { source: 'local', id: login!.id }
    await call(channels.copy, ref)
    expect(mocks.clipboard).toBe('local-pw')
    await vi.advanceTimersByTimeAsync(CLIPBOARD_MS)
    expect(mocks.clipboard).toBe('')
    await call(channels.copy, ref)
    mocks.clipboard = 'mine'
    await vi.advanceTimersByTimeAsync(CLIPBOARD_MS)
    expect(mocks.clipboard).toBe('mine')
    await call(channels.copy, ref)
    mocks.appListeners.get('will-quit')!()
    expect(mocks.clipboard).toBe('')
    expect(vault.abandon).toHaveBeenCalled()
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
