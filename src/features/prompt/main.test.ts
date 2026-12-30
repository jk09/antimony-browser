import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { MenuItemConstructorOptions } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../app/main/features'

const userData = mkdtempSync(join(tmpdir(), 'antimony-prompt-'))
const quitListeners: (() => void)[] = []
let created: ((event: unknown, contents: unknown) => void) | null = null
vi.mock('electron', () => ({
  app: {
    getPath: () => userData,
    on: (event: string, listener: never) => {
      if (event === 'will-quit') quitListeners.push(listener)
      if (event === 'web-contents-created') created = listener
    },
  },
}))

const image = {
  getSize: () => ({ width: 2000, height: 1000 }),
  resize: vi.fn(() => image),
  toJPEG: () => Buffer.from('jpeg'),
}
const page = { focus: vi.fn(), capturePage: vi.fn(async () => image) }
let pageContents: typeof page | null = page
let inView = true
const setHidden = vi.fn()
interface Area {
  window: { webContents: unknown }
  contents: () => unknown
}
let onArea: (area: Area) => void = () => {}
let areas: Area[] = []
let focused = 0
vi.mock('../navigation/main', () => ({
  onPageArea: (listener: typeof onArea) => (onArea = listener),
  pageAreaOf: (contents: unknown) =>
    areas.find((area) => area.window.webContents === contents || area.contents() === contents) ??
    null,
  focusedPageArea: () => areas[focused],
}))

const { isFieldOfViewKey, isSidebarPromptKey, isToggleKey, register } = await import('./main')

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
  const ipc = { handle: (channel: string, fn: never) => handlers.set(channel, fn), send: vi.fn() }
  const ctx = {
    window: { webContents: fakeContents() },
    browsingSession: { name: 'browsing' },
    ipc,
    everyWindow: ipc,
    fileMenu: [] as MenuItemConstructorOptions[],
  }
  register(ctx as unknown as MainContext)
  areas = []
  focused = 0
  const open = (area: object) => {
    areas.push(area as Area)
    onArea(area as Area)
  }
  open({
    ...ctx,
    main: true,
    contents: () => pageContents,
    inView: () => inView,
    page: { setHidden },
  })
  return {
    ctx,
    call: (channel: string, ...args: unknown[]) => handlers.get(channel)!(...args),
    open,
  }
}

describe('prompt main', () => {
  it('acts on the window with the focus from the menu, and on the window the key is pressed in', () => {
    const { ctx, open } = setup()
    const own = fakeContents()
    const page = fakeContents(ctx.browsingSession)
    const ipc = { handle: vi.fn(), send: vi.fn() }
    open({ window: { webContents: own }, ipc, contents: () => page, page: { setHidden } })
    const item = (id: string) =>
      (ctx.fileMenu.find((entry) => entry.id === id)!.click as () => void)()
    focused = 1
    item('prompt-toggle')
    item('prompt')
    expect(ipc.send.mock.calls).toEqual([
      [channels.toggle, null],
      [channels.open, null],
    ])
    expect(own.focus).toHaveBeenCalledTimes(2)
    focused = 0
    const input = key({
      alt: true,
      ...(process.platform === 'darwin' && { control: false, meta: true }),
    })
    own.input!({ preventDefault: vi.fn() }, input)
    expect(ipc.send).toHaveBeenCalledTimes(3)
    expect(ctx.ipc.send).not.toHaveBeenCalled()
  })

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

  it('adds File → Toggle Assistant (Ctrl/Cmd+Alt+B), which focuses the chrome UI and toggles', () => {
    const { ctx } = setup()
    const item = ctx.fileMenu.find((entry) => entry.id === 'prompt-toggle')
    expect(item).toMatchObject({ label: 'Toggle Assistant', accelerator: 'CmdOrCtrl+Alt+B' })
    ;(item!.click as () => void)()
    expect(ctx.window.webContents.focus).toHaveBeenCalled()
    expect(ctx.ipc.send).toHaveBeenCalledWith(channels.toggle, null)
  })

  it('matches Ctrl+Alt+B (Cmd+Option+B on macOS) pressed or held, not with other modifiers', () => {
    const b = (extra: Partial<Electron.Input> = {}) => key({ alt: true, code: 'KeyB', ...extra })
    expect(isToggleKey(b(), 'win32')).toBe(true)
    expect(isToggleKey(b({ key: 'B' }), 'linux')).toBe(true)
    expect(isToggleKey(b({ key: '∫', control: false, meta: true }), 'darwin')).toBe(true)
    expect(isToggleKey(b({ control: false, meta: true }), 'win32')).toBe(false)
    expect(isToggleKey(b(), 'darwin')).toBe(false)
    expect(isToggleKey(b({ isAutoRepeat: true }), 'win32')).toBe(true)
    expect(isToggleKey(b({ type: 'keyUp' }), 'win32')).toBe(false)
    expect(isToggleKey(b({ shift: true }), 'win32')).toBe(false)
    expect(isToggleKey(b({ alt: false }), 'win32')).toBe(false)
    expect(isToggleKey(b({ key: 'l', code: 'KeyL' }), 'win32')).toBe(false)
  })

  it('leaves AltGr+B alone where it types a character (Czech and Slovak layouts)', () => {
    expect(isToggleKey(key({ key: '{', code: 'KeyB', alt: true }), 'win32')).toBe(false)
  })

  it('toggles once on Ctrl/Cmd+Alt+B in the chrome UI or a page, before the page or menu sees it', () => {
    const { ctx } = setup()
    const page = fakeContents(ctx.browsingSession)
    const other = fakeContents({ name: 'other' })
    created!({}, page)
    created!({}, other)
    expect(other.input).toBeNull()

    const command = {
      alt: true,
      ...(process.platform === 'darwin' && { control: false, meta: true }),
    }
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

  it('adds File → Field of View Prompt… (Ctrl/Cmd+I) and Assistant Prompt (Ctrl/Cmd+Alt+I)', () => {
    const { ctx } = setup()
    const fov = ctx.fileMenu.find((entry) => entry.id === 'prompt-field-of-view')
    expect(fov).toMatchObject({ accelerator: 'CmdOrCtrl+I' })
    ;(fov!.click as () => void)()
    expect(ctx.window.webContents.focus).toHaveBeenCalled()
    expect(ctx.ipc.send).toHaveBeenCalledWith(channels.fieldOfView, null)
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

  it('opens the field of view and the sidebar prompt from keys, once, in pages too', () => {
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
    expect(ctx.ipc.send).toHaveBeenLastCalledWith(channels.fieldOfView, null)
    expect(press({ key: 'i', alt: true })).toHaveBeenCalledOnce()
    expect(ctx.ipc.send).toHaveBeenLastCalledWith(channels.open, null)
    ctx.ipc.send.mockClear()
    expect(press({ key: 'i', isAutoRepeat: true })).toHaveBeenCalledOnce()
    expect(ctx.ipc.send).not.toHaveBeenCalled()
  })

  it('covers the page with a snapshot of it, and uncovers it', async () => {
    const { call } = setup()
    const snapshot = await call(channels.coverPage)
    expect(snapshot).toBe(`data:image/jpeg;base64,${Buffer.from('jpeg').toString('base64')}`)
    expect(image.resize).toHaveBeenCalledWith({ width: 1280 })
    expect(setHidden).toHaveBeenLastCalledWith(true, 'prompt')
    call(channels.uncoverPage)
    expect(setHidden).toHaveBeenLastCalledWith(false, 'prompt')
  })

  it('still hides the page when the snapshot fails, and has none without a page', async () => {
    const { call } = setup()
    page.capturePage.mockRejectedValueOnce(new Error('gone'))
    expect(await call(channels.coverPage)).toBeNull()
    expect(setHidden).toHaveBeenLastCalledWith(true, 'prompt')
    pageContents = null
    expect(await call(channels.coverPage)).toBeNull()
    pageContents = page
    // A page that couldn't load is hidden and may never paint.
    inView = false
    page.capturePage.mockClear()
    expect(await call(channels.coverPage)).toBeNull()
    expect(page.capturePage).not.toHaveBeenCalled()
    inView = true
  })

  it('focuses the page on request, and does nothing without one', () => {
    const { call } = setup()
    call(channels.focusPage)
    expect(page.focus).toHaveBeenCalledOnce()
    pageContents = null
    expect(() => call(channels.focusPage)).not.toThrow()
    pageContents = page
  })
})
