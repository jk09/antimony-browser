import { EventEmitter } from 'node:events'
import type { MenuItemConstructorOptions } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../app/main/features'

const mocks = vi.hoisted(() => ({
  focused: null as unknown,
  created: null as ((event: unknown, contents: unknown) => void) | null,
  onArea: null as ((area: unknown) => void) | null,
}))

vi.mock('electron', () => ({
  app: { on: (_event: string, listener: never) => (mocks.created = listener) },
  BrowserWindow: { getFocusedWindow: () => mocks.focused },
}))
vi.mock('../navigation/main', () => ({
  onPageArea: (listener: never) => (mocks.onArea = listener),
}))

const { register } = await import('./main')
const { channels } = await import('./ipc')

const session = {}

class FakePage extends EventEmitter {
  session = session
  requests = 0
  focus = vi.fn()
  findInPage = vi.fn((_text: string, _options: object) => ++this.requests)
  stopFindInPage = vi.fn()
  isDestroyed = () => false
  loading = false
  isLoadingMainFrame = () => this.loading
  found(matches: number, active: number, more: object = {}) {
    const result = { requestId: this.requests, matches, activeMatchOrdinal: active }
    this.emit('found-in-page', {}, { ...result, finalUpdate: true, ...more })
  }
}

const newPage = () => {
  const page = new FakePage()
  mocks.created!({}, page)
  return page
}

/** A window with a page area showing a page. */
function newWindow(window = Object.assign(new EventEmitter(), { webContents: new FakePage() })) {
  const handlers = new Map<string, (value?: unknown) => unknown>()
  const send = vi.fn()
  let page: FakePage | null = newPage()
  let changed = () => {}
  const result = {
    window,
    send,
    inView: true,
    page,
    call: (channel: string, value?: unknown) => handlers.get(channel)!(value),
    show(next: FakePage | null) {
      page = next
      changed()
    },
    /** Presses a key in the page, or in the chrome UI; whether it was caught. */
    press(key: string, held: object = {}, contents = page!) {
      const preventDefault = vi.fn()
      const input = { type: 'keyDown', key, control: false, meta: false, alt: false, shift: false }
      contents.emit('before-input-event', { preventDefault }, { ...input, ...held })
      return preventDefault.mock.calls.length > 0
    },
  }
  mocks.onArea!({
    window,
    ipc: { handle: (channel: string, fn: never) => handlers.set(channel, fn), send },
    contents: () => page,
    inView: () => result.inView,
    onPageChanged: (listener: () => void) => (changed = listener),
  })
  return result
}

const ctrl = process.platform === 'darwin' ? { meta: true } : { control: true }

let fileMenu: MenuItemConstructorOptions[]
let main: ReturnType<typeof newWindow>

beforeEach(() => {
  fileMenu = []
  mocks.focused = null
  const window = Object.assign(new EventEmitter(), { webContents: new FakePage() })
  register({ window, browsingSession: session, fileMenu } as unknown as MainContext)
  main = newWindow(window)
})

describe('find in page', () => {
  it('opens from the page, the chrome UI and the menu, giving the bar the keyboard', () => {
    expect(main.press('f', ctrl)).toBe(true)
    expect(main.window.webContents.focus).toHaveBeenCalledOnce()
    expect(main.press('f', ctrl, main.window.webContents)).toBe(true)
    ;(fileMenu[0]!.click as () => void)()
    expect(main.send.mock.calls.filter(([channel]) => channel === channels.open)).toHaveLength(3)
    // A held key opens once.
    expect(main.press('f', { ...ctrl, isAutoRepeat: true })).toBe(true)
    expect(main.send).toHaveBeenCalledTimes(3)
  })

  it('does not open without a page in view', () => {
    main.inView = false
    main.press('f', ctrl)
    main.inView = true
    main.show(null)
    main.press('f', ctrl, main.window.webContents)
    expect(main.send).not.toHaveBeenCalled()
    main.call(channels.search, 'cat')
    expect(main.page.findInPage).not.toHaveBeenCalled()
  })

  it('starts a new search for each text and steps through its matches', () => {
    main.press('f', ctrl)
    main.call(channels.search, 'cat')
    expect(main.page.findInPage).toHaveBeenLastCalledWith('cat', { findNext: true })
    main.call(channels.step, 'previous')
    expect(main.page.findInPage).toHaveBeenLastCalledWith('cat', {
      forward: false,
      findNext: false,
    })
    expect(main.press('F3')).toBe(true)
    expect(main.page.findInPage).toHaveBeenLastCalledWith('cat', { forward: true, findNext: false })
    // Stepping from the page leaves the keyboard there.
    expect(main.window.webContents.focus).toHaveBeenCalledOnce()
  })

  it('reports the count of the last request, and "none" only once it is certain', () => {
    main.press('f', ctrl)
    main.call(channels.search, 'cat')
    main.send.mockClear()
    main.page.found(0, 0, { finalUpdate: false })
    main.page.found(3, 1, { requestId: 99 })
    expect(main.send).not.toHaveBeenCalled()
    main.page.found(3, 1)
    expect(main.send).toHaveBeenLastCalledWith(channels.resultChanged, { matches: 3, active: 1 })
    main.call(channels.search, 'dog')
    main.page.found(0, 0)
    expect(main.send).toHaveBeenLastCalledWith(channels.resultChanged, { matches: 0, active: 0 })
  })

  it('removes the marks when emptied; closing keeps the match selected and focuses the page', () => {
    main.press('f', ctrl)
    main.call(channels.search, 'cat')
    main.call(channels.search, '')
    expect(main.page.stopFindInPage).toHaveBeenLastCalledWith('clearSelection')
    main.call(channels.search, 'cat')
    main.call(channels.close)
    expect(main.page.stopFindInPage).toHaveBeenLastCalledWith('keepSelection')
    expect(main.page.focus).toHaveBeenCalledOnce()
    // Closed: the step keys open the bar again.
    main.send.mockClear()
    main.press('F3')
    expect(main.send).toHaveBeenCalledWith(channels.open, null)
  })

  it('closes when the page loads another document or another tab is shown', () => {
    main.press('f', ctrl)
    main.call(channels.search, 'cat')
    main.page.emit('did-navigate')
    expect(main.send).toHaveBeenLastCalledWith(channels.closed, null)
    main.press('f', ctrl)
    main.call(channels.search, 'cat')
    main.page.stopFindInPage.mockClear()
    main.show(newPage())
    expect(main.page.stopFindInPage).toHaveBeenCalledOnce()
    expect(main.send).toHaveBeenLastCalledWith(channels.closed, null)
    expect(main.page.listenerCount('found-in-page')).toBe(0)
    expect(main.page.listenerCount('did-navigate')).toBe(0)
  })

  it('stays open for the page that was loading when it opened, and searches that', () => {
    main.page.loading = true
    main.press('f', ctrl)
    main.call(channels.search, 'cat')
    main.page.emit('did-navigate')
    expect(main.send).not.toHaveBeenCalledWith(channels.closed, null)
    main.page.emit('did-stop-loading')
    expect(main.page.findInPage).toHaveBeenCalledTimes(2)
    expect(main.page.findInPage).toHaveBeenLastCalledWith('cat', { findNext: true })
    // The next page is another one.
    main.page.emit('did-navigate')
    expect(main.send).toHaveBeenLastCalledWith(channels.closed, null)
  })

  it('stays open when the shown page only reports something new', () => {
    main.press('f', ctrl)
    main.show(main.page)
    expect(main.send).not.toHaveBeenCalledWith(channels.closed, null)
  })

  it('searches each window on its own', () => {
    const own = newWindow()
    own.press('f', ctrl)
    own.call(channels.search, 'cat')
    expect(own.page.findInPage).toHaveBeenCalledOnce()
    expect(main.send).not.toHaveBeenCalled()
    expect(main.page.findInPage).not.toHaveBeenCalled()
    mocks.focused = own.window
    own.send.mockClear()
    ;(fileMenu[0]!.click as () => void)()
    expect(own.send).toHaveBeenCalledWith(channels.open, null)
    own.window.emit('closed')
    ;(fileMenu[0]!.click as () => void)()
    expect(main.send).toHaveBeenCalledWith(channels.open, null)
  })

  it('rejects invalid arguments', () => {
    expect(() => main.call(channels.search, 5)).toThrow(TypeError)
    expect(() => main.call(channels.search, 'a'.repeat(1001))).toThrow(TypeError)
    expect(() => main.call(channels.step, 'up')).toThrow(TypeError)
  })
})
