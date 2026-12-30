import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow, WebContents } from 'electron'

class FakeContents {
  listeners = new Map<string, (event?: unknown) => void>()
  focused = false
  zoom = 1
  on = (name: string, listener: (event?: unknown) => void) => this.listeners.set(name, listener)
  once = this.on
  isFocused = () => this.focused
  focus = vi.fn(() => (this.focused = true))
  setZoomFactor = vi.fn()
}
const views: FakeView[] = []
class FakeView {
  webContents = new FakeContents()
  visible = true
  options: { webPreferences: object }
  setBounds = vi.fn()
  setBackgroundColor = vi.fn()
  setVisible = (visible: boolean) => (this.visible = visible)
  getVisible = () => this.visible
  constructor(options: { webPreferences: object }) {
    this.options = options
    views.push(this)
  }
}
vi.mock('electron', () => ({
  WebContentsView: class {
    constructor(options: { webPreferences: object }) {
      return new FakeView(options)
    }
  },
  webContents: { getFocusedWebContents: () => null },
  app: {},
}))
const { providePageOverlay } = await import('./page-overlay')

const SEARCH_POPUP = 'search'
const PLACE = 'test:place'

type Asked = { url: string; frameName: string }
type Answer = { action: string; createWindow?: (options: object) => WebContents }

function setUp() {
  let ask!: (asked: Asked) => Answer
  let place!: (box: unknown) => void
  const children: FakeView[] = []
  const chromeUi = {
    setWindowOpenHandler: (handler: typeof ask) => (ask = handler),
    getZoomFactor: () => 1.5,
    focus: vi.fn(),
  }
  const window = {
    webContents: chromeUi,
    isDestroyed: () => false,
    isFocused: () => true,
    contentView: {
      addChildView: (view: FakeView) => children.push(view),
      removeChildView: (view: FakeView) => {
        if (children.includes(view)) children.splice(children.indexOf(view), 1)
      },
    },
  } as unknown as BrowserWindow
  const ipc = {
    handle: (channel: string, handler: typeof place) => {
      if (channel === PLACE) place = handler
    },
    send: () => {},
  }
  const opened = vi.fn()
  providePageOverlay(window, ipc, { name: SEARCH_POPUP, place: PLACE }, opened)
  const other = vi.fn()
  providePageOverlay(window, ipc, { name: 'menu', place: 'test:place-menu' }, other)
  const open = () => {
    ask({ url: 'about:blank', frameName: SEARCH_POPUP }).createWindow!({
      webPreferences: { preload: 'preload.cjs', sandbox: false },
    })
    return views.at(-1)!
  }
  return { ask, place, children, chromeUi, opened, other, open }
}

describe('a popup over the page', () => {
  beforeEach(() => void (views.length = 0))

  it('is the only kind of window the chrome UI may open, without a preload and locked', () => {
    const { ask, open, opened, other } = setUp()
    expect(ask({ url: 'https://site.example', frameName: SEARCH_POPUP }).action).toBe('deny')
    expect(ask({ url: 'about:blank', frameName: 'unknown' }).action).toBe('deny')
    const view = open()
    expect(view.options.webPreferences).toMatchObject({ preload: undefined, sandbox: true })
    expect(opened).toHaveBeenCalledWith(view.webContents)
    expect(other).not.toHaveBeenCalled()
    expect(ask({ url: 'about:blank', frameName: 'menu' }).action).toBe('allow')
    const event = { preventDefault: vi.fn() }
    view.webContents.listeners.get('will-navigate')!(event)
    expect(event.preventDefault).toHaveBeenCalled()
  })

  it('shows once it has a place, with the keyboard, scaled by the chrome UI’s zoom', () => {
    const { place, children, open } = setUp()
    place({ x: 0, y: 0, width: 1, height: 1 })
    const view = open()
    expect(children).toEqual([])
    place({ x: 10, y: 30, width: 100, height: 50 })
    expect(children).toEqual([view])
    expect(view.setBounds).toHaveBeenLastCalledWith({ x: 15, y: 45, width: 150, height: 75 })
    place({ x: 10, y: 30, width: 100, height: 90 })
    expect(view.webContents.focus).toHaveBeenCalledOnce()
    for (const box of [null, 'x', {}, { x: -1, y: 0, width: 1, height: 1 }]) {
      expect(() => place(box)).toThrow(TypeError)
    }
  })

  it('goes when the chrome UI closes it, which gets the keyboard back; an older one takes nothing', () => {
    const { place, children, chromeUi, open } = setUp()
    const first = open()
    const second = open()
    place({ x: 0, y: 0, width: 1, height: 1 })
    first.webContents.listeners.get('destroyed')!()
    expect(children).toEqual([second])
    chromeUi.focus.mockClear()
    second.webContents.listeners.get('destroyed')!()
    expect(children).toEqual([])
    expect(chromeUi.focus).toHaveBeenCalledOnce()
  })
})
