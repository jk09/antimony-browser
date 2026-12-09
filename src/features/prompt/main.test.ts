import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { MenuItemConstructorOptions } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../app/main/features'

const userData = mkdtempSync(join(tmpdir(), 'antimony-prompt-'))
const quitListeners: (() => void)[] = []
let created: ((event: unknown, contents: unknown) => void) | null = null
/** The badge views created, with what was run in them. */
const badgeViews: {
  bounds: unknown
  visible: boolean
  url: string
  scripts: string[]
  listeners: Map<string, (...args: unknown[]) => void>
}[] = []
vi.mock('electron', () => ({
  app: {
    getPath: () => userData,
    on: (event: string, listener: never) => {
      if (event === 'will-quit') quitListeners.push(listener)
      if (event === 'web-contents-created') created = listener
    },
  },
  session: {
    fromPartition: (name: string) => ({
      name,
      setPermissionRequestHandler: vi.fn(),
      setPermissionCheckHandler: vi.fn(),
    }),
  },
  WebContentsView: class {
    record = {
      bounds: null as unknown,
      visible: true,
      url: '',
      scripts: [] as string[],
      listeners: new Map<string, (...args: unknown[]) => void>(),
    }
    webContents = {
      on: (event: string, listener: (...args: unknown[]) => void) =>
        this.record.listeners.set(event, listener),
      loadURL: async (url: string) => {
        this.record.url = url
      },
      executeJavaScript: async (code: string) => this.record.scripts.push(code),
      setZoomFactor: vi.fn(),
      isDestroyed: () => false,
    }
    constructor() {
      badgeViews.push(this.record)
    }
    setBackgroundColor() {}
    setBounds(bounds: unknown) {
      this.record.bounds = bounds
    }
    setVisible(visible: boolean) {
      this.record.visible = visible
    }
  },
}))

const image = {
  getSize: () => ({ width: 2000, height: 1000 }),
  resize: vi.fn(() => image),
  toJPEG: () => Buffer.from('jpeg'),
}
const page = { focus: vi.fn(), capturePage: vi.fn(async () => image) }
let pageContents: typeof page | null = page
const setHidden = vi.fn()
let pageListener: ((event: { type: string }) => void) | null = null
vi.mock('../navigation/main', () => ({
  getPage: () => ({ contents: () => pageContents, setHidden }),
  onPageEvent: (listener: never) => {
    pageListener = listener
  },
}))

const { isFieldOfViewKey, isShowResultKey, isSidebarPromptKey, isToggleKey, register } =
  await import('./main')

type InputListener = (event: { preventDefault: () => void }, input: Electron.Input) => void
/** A webContents that records its before-input-event listener. */
function fakeContents(session: unknown = {}) {
  const contents = {
    session,
    focus: vi.fn(),
    input: null as InputListener | null,
    on: (event: string, listener: InputListener) => {
      if (event === 'before-input-event') contents.input = listener
    },
  }
  return contents
}

const key = (overrides: Partial<Electron.Input> = {}) =>
  ({
    type: 'keyDown',
    key: 'b',
    control: true,
    meta: false,
    alt: false,
    shift: false,
    isAutoRepeat: false,
    ...overrides,
  }) as Electron.Input
const { channels } = await import('./ipc')

function setup() {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const ctx = {
    window: {
      webContents: Object.assign(fakeContents(), { getZoomFactor: () => 2 }),
      contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
    },
    browsingSession: { name: 'browsing' },
    ipc: { handle: (channel: string, fn: never) => handlers.set(channel, fn), send: vi.fn() },
    fileMenu: [] as MenuItemConstructorOptions[],
  }
  register(ctx as unknown as MainContext)
  return { ctx, call: (channel: string, ...args: unknown[]) => handlers.get(channel)!(...args) }
}

describe('prompt main', () => {
  it('records history, keeps it across restarts and clears it', () => {
    const first = setup()
    first.call(channels.record, { kind: 'url', text: 'https://a.com/' })
    first.call(channels.record, { kind: 'command', text: '/key sk-ant-secret-key' })
    first.call(channels.record, { kind: 'query', text: 'hello' })
    quitListeners.forEach((flush) => flush())
    expect(readFileSync(join(userData, 'prompt-history.json'), 'utf8')).not.toContain('secret')

    const second = setup()
    expect((second.call(channels.history) as { text: string }[]).map((e) => e.text)).toEqual([
      'hello',
      '/key',
      'https://a.com/',
    ])
    second.call(channels.clearHistory)
    expect(second.call(channels.history)).toEqual([])
  })

  it('rejects malformed entries', () => {
    const { call } = setup()
    for (const bad of [
      null,
      { kind: 'secret', text: 'x' },
      { kind: 'query', text: 3 },
      { kind: 'query', text: 'x'.repeat(3000) },
    ]) {
      expect(() => call(channels.record, bad)).toThrow(TypeError)
    }
  })

  it('adds File → Prompt… (Ctrl/Cmd+L), which focuses the chrome UI and opens the prompt', () => {
    const { ctx } = setup()
    const [item] = ctx.fileMenu
    expect(item).toMatchObject({ id: 'prompt', label: 'Prompt…', accelerator: 'CmdOrCtrl+L' })
    ;(item!.click as () => void)()
    expect(ctx.window.webContents.focus).toHaveBeenCalled()
    expect(ctx.ipc.send).toHaveBeenCalledWith(channels.open, null)
  })

  it('adds File → Toggle Side Panel (Ctrl/Cmd+B), which focuses the chrome UI and toggles', () => {
    const { ctx } = setup()
    const item = ctx.fileMenu.find((entry) => entry.id === 'prompt-toggle')
    expect(item).toMatchObject({ label: 'Toggle Side Panel', accelerator: 'CmdOrCtrl+B' })
    ;(item!.click as () => void)()
    expect(ctx.window.webContents.focus).toHaveBeenCalled()
    expect(ctx.ipc.send).toHaveBeenCalledWith(channels.toggle, null)
  })

  it('matches Ctrl+B (Cmd+B on macOS) pressed or held, not with other modifiers', () => {
    expect(isToggleKey(key(), 'win32')).toBe(true)
    expect(isToggleKey(key({ key: 'B' }), 'linux')).toBe(true)
    expect(isToggleKey(key({ control: false, meta: true }), 'darwin')).toBe(true)
    expect(isToggleKey(key({ control: false, meta: true }), 'win32')).toBe(false)
    expect(isToggleKey(key(), 'darwin')).toBe(false)
    expect(isToggleKey(key({ isAutoRepeat: true }), 'win32')).toBe(true)
    expect(isToggleKey(key({ type: 'keyUp' }), 'win32')).toBe(false)
    expect(isToggleKey(key({ shift: true }), 'win32')).toBe(false)
    expect(isToggleKey(key({ alt: true }), 'win32')).toBe(false)
    expect(isToggleKey(key({ key: 'l' }), 'win32')).toBe(false)
  })

  it('toggles once on Ctrl/Cmd+B in the chrome UI or a page, before the page or menu sees it', () => {
    const { ctx } = setup()
    const page = fakeContents(ctx.browsingSession)
    const other = fakeContents({ name: 'other' })
    created!({}, page)
    created!({}, other)
    expect(other.input).toBeNull()

    const command = process.platform === 'darwin' ? { control: false, meta: true } : {}
    for (const contents of [ctx.window.webContents, page]) {
      ctx.ipc.send.mockClear()
      const event = { preventDefault: vi.fn() }
      contents.input!(event, key(command))
      expect(event.preventDefault).toHaveBeenCalledOnce()
      expect(ctx.ipc.send).toHaveBeenCalledExactlyOnceWith(channels.toggle, null)
    }

    // Held: the repeats are swallowed too (the menu accelerator would toggle on each) but don't toggle.
    ctx.ipc.send.mockClear()
    const held = { preventDefault: vi.fn() }
    page.input!(held, key({ ...command, isAutoRepeat: true }))
    expect(held.preventDefault).toHaveBeenCalledOnce()
    expect(ctx.ipc.send).not.toHaveBeenCalled()

    ctx.ipc.send.mockClear()
    const typed = { preventDefault: vi.fn() }
    page.input!(typed, key({ key: 'a' }))
    expect(typed.preventDefault).not.toHaveBeenCalled()
    expect(ctx.ipc.send).not.toHaveBeenCalled()
  })

  it('opens the same prompt from Ctrl/Cmd+I and Ctrl/Cmd+Alt+I, and shows a result with Ctrl/Cmd+J', () => {
    const { ctx } = setup()
    const fov = ctx.fileMenu.find((entry) => entry.id === 'prompt-field-of-view')
    expect(fov).toMatchObject({ accelerator: 'CmdOrCtrl+I' })
    ;(fov!.click as () => void)()
    expect(ctx.window.webContents.focus).toHaveBeenCalled()
    expect(ctx.ipc.send).toHaveBeenCalledWith(channels.open, null)
    const result = ctx.fileMenu.find((entry) => entry.id === 'prompt-show-result')
    expect(result).toMatchObject({ accelerator: 'CmdOrCtrl+J' })
    ;(result!.click as () => void)()
    expect(ctx.ipc.send).toHaveBeenCalledWith(channels.showResult, null)
    ctx.ipc.send.mockClear()
    const sidebar = ctx.fileMenu.find((entry) => entry.id === 'prompt-sidebar')
    expect(sidebar).toMatchObject({ accelerator: 'CmdOrCtrl+Alt+I' })
    ;(sidebar!.click as () => void)()
    expect(ctx.ipc.send).toHaveBeenCalledWith(channels.open, null)
  })

  it('matches Ctrl/Cmd+I and Ctrl/Cmd+Alt+I (by key code) and nothing else', () => {
    const i = { key: 'i' }
    expect(isFieldOfViewKey(key(i), 'win32')).toBe(true)
    expect(isFieldOfViewKey(key({ ...i, control: false, meta: true }), 'darwin')).toBe(true)
    expect(isFieldOfViewKey(key({ ...i, alt: true }), 'win32')).toBe(false)
    expect(isFieldOfViewKey(key({ ...i, shift: true }), 'win32')).toBe(false)
    expect(isFieldOfViewKey(key({ key: 'b' }), 'win32')).toBe(false)
    expect(isSidebarPromptKey(key({ ...i, alt: true }), 'linux')).toBe(true)
    expect(
      isSidebarPromptKey(
        key({ key: 'ˆ', code: 'KeyI', alt: true, control: false, meta: true } as never),
        'darwin',
      ),
    ).toBe(true)
    expect(isSidebarPromptKey(key(i), 'linux')).toBe(false)
    expect(isSidebarPromptKey(key({ ...i, alt: true, type: 'keyUp' }), 'linux')).toBe(false)
  })

  it('opens the prompt and shows results from keys, once, in pages too', () => {
    const { ctx } = setup()
    const contents = fakeContents(ctx.browsingSession)
    created!({}, contents)
    const command = process.platform === 'darwin' ? { control: false, meta: true } : {}
    const press = (extra: Partial<Electron.Input>) => {
      const event = { preventDefault: vi.fn() }
      contents.input!(event, key({ ...command, ...extra }))
      return event.preventDefault
    }
    expect(press({ key: 'i' })).toHaveBeenCalledOnce()
    expect(ctx.ipc.send).toHaveBeenLastCalledWith(channels.open, null)
    expect(press({ key: 'j' })).toHaveBeenCalledOnce()
    expect(ctx.ipc.send).toHaveBeenLastCalledWith(channels.showResult, null)
    expect(press({ key: 'i', alt: true })).toHaveBeenCalledOnce()
    expect(ctx.ipc.send).toHaveBeenLastCalledWith(channels.open, null)
    ctx.ipc.send.mockClear()
    expect(press({ key: 'i', isAutoRepeat: true })).toHaveBeenCalledOnce()
    expect(ctx.ipc.send).not.toHaveBeenCalled()
  })

  it('matches Ctrl/Cmd+J only', () => {
    expect(isShowResultKey(key({ key: 'j' }), 'win32')).toBe(true)
    expect(isShowResultKey(key({ key: 'J', control: false, meta: true }), 'darwin')).toBe(true)
    expect(isShowResultKey(key({ key: 'j', shift: true }), 'win32')).toBe(false)
    expect(isShowResultKey(key({ key: 'j', alt: true }), 'win32')).toBe(false)
  })

  it('draws the corner badge in a view of its own above the page, and reports its clicks', async () => {
    const { ctx, call } = setup()
    const badge = {
      state: 'ready',
      text: 'Result ready · Ctrl+J',
      action: { kind: 'open', label: 'Show' },
      rect: { x: 600, y: 650, width: 200, height: 26 },
      colors: {
        bg: '#fff',
        fg: '#111',
        line: 'rgba(0, 0, 0, 0.1)',
        accent: '#b8381a',
        error: 'oklch(1 2 3)',
      },
    }
    await call(channels.setBadge, badge)
    const view = badgeViews.at(-1)!
    expect(view.url).toMatch(/^data:text\/html/)
    // The chrome UI's CSS pixels, times its zoom factor.
    expect(view.bounds).toEqual({ x: 1200, y: 1300, width: 400, height: 52 })
    expect(ctx.window.contentView.addChildView).toHaveBeenCalledTimes(1)
    const script = view.scripts.at(-1)!
    expect(script).toMatch(/^render\(\{/)
    expect(script).toContain('Result ready · Ctrl+J')
    // A colour it can't check falls back to the default.
    expect(script).toContain('"error":"#b3261e"')
    // A page shown later would cover it: it goes on top again.
    pageListener!({ type: 'activated' })
    expect(ctx.window.contentView.addChildView).toHaveBeenCalledTimes(2)

    view.listeners.get('did-navigate-in-page')!({}, 'data:text/html,x#3-open')
    expect(ctx.ipc.send).toHaveBeenLastCalledWith(channels.badgeAction, 'open')
    expect(page.focus).toHaveBeenCalled()
    ctx.ipc.send.mockClear()
    view.listeners.get('did-navigate-in-page')!({}, 'data:text/html,x#evil')
    expect(ctx.ipc.send).not.toHaveBeenCalled()
    const navigate = { preventDefault: vi.fn() }
    view.listeners.get('will-navigate')!(navigate)
    expect(navigate.preventDefault).toHaveBeenCalled()

    await call(channels.setBadge, null)
    expect(ctx.window.contentView.removeChildView).toHaveBeenCalledOnce()
    expect(() => call(channels.setBadge, { ...badge, text: 3 })).toThrow(TypeError)
    expect(() => call(channels.setBadge, { ...badge, rect: { x: -1 } })).toThrow(TypeError)
  })

  it('covers the page with a snapshot of it, and uncovers it', async () => {
    const { call } = setup()
    const snapshot = await call(channels.coverPage)
    expect(snapshot).toBe(`data:image/jpeg;base64,${Buffer.from('jpeg').toString('base64')}`)
    expect(image.resize).toHaveBeenCalledWith({ width: 1280 })
    expect(setHidden).toHaveBeenLastCalledWith(true)
    call(channels.uncoverPage)
    expect(setHidden).toHaveBeenLastCalledWith(false)
  })

  it('still hides the page when the snapshot fails, and has none without a page', async () => {
    const { call } = setup()
    page.capturePage.mockRejectedValueOnce(new Error('gone'))
    expect(await call(channels.coverPage)).toBeNull()
    expect(setHidden).toHaveBeenLastCalledWith(true)
    pageContents = null
    expect(await call(channels.coverPage)).toBeNull()
    pageContents = page
  })

  it('focuses the page on request, and does nothing without one', () => {
    const { call } = setup()
    page.focus.mockClear()
    call(channels.focusPage)
    expect(page.focus).toHaveBeenCalledOnce()
    pageContents = null
    expect(() => call(channels.focusPage)).not.toThrow()
    pageContents = page
  })
})
