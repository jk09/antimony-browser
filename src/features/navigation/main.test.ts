import type { MenuItemConstructorOptions } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../app/main/features'
import type { NavigationState } from './ipc'
import type { PageAreaView } from './main'

type Listener = (...args: unknown[]) => void

class FakeWebContents {
  listeners = new Map<string, Listener>()
  loadURL = vi.fn((_url: string, _options?: unknown) => Promise.resolve())
  focus = vi.fn()
  reload = vi.fn()
  stop = vi.fn()
  loading = false
  index = -1
  urls: string[] = []
  navigationHistory = {
    canGoBack: () => true,
    canGoForward: () => false,
    goBack: vi.fn(),
    goForward: vi.fn(),
    goToIndex: vi.fn(),
    restore: vi.fn((_options: unknown) => Promise.resolve()),
    getActiveIndex: () => this.index,
    getAllEntries: () => this.urls.map((url) => ({ url, title: '' })),
  }
  close = vi.fn()
  destroyed = false
  isDestroyed = () => this.destroyed
  once = this.on.bind(this)
  isCrashed = () => false
  isFocused = vi.fn(() => false)
  getOSProcessId = () => 42
  forcefullyCrashRenderer = vi.fn()
  mainFrame = { executeJavaScript: vi.fn((_code: string): Promise<unknown> => Promise.resolve(0)) }
  getURL = () => 'https://example.com/'
  getTitle = () => 'Example'
  isLoading = () => this.loading
  zoomFactor = 1
  getZoomFactor = () => this.zoomFactor
  setZoomFactor = (factor: number) => void (this.zoomFactor = factor)
  audible = false
  muted = false
  isCurrentlyAudible = () => this.audible
  isAudioMuted = () => this.muted
  players = 'idle'
  executeJavaScriptInIsolatedWorld = vi.fn(async () => this.players)
  setAudioMuted = vi.fn((muted: boolean) => {
    this.muted = muted
  })
  off(event: string) {
    this.listeners.delete(event)
    return this
  }
  windowOpenHandler?: (details: unknown) => unknown
  setWindowOpenHandler(handler: (details: unknown) => unknown) {
    this.windowOpenHandler = handler
  }
  on(event: string, listener: Listener) {
    this.listeners.set(event, listener)
    return this
  }
}

/** Does what Electron does with the handler's answer; `made`: Chromium's page for a pop-up. */
function openFrom(page: FakeWebContents, details: object, made?: FakeWebContents) {
  const answer = page.windowOpenHandler!({ features: '', ...details }) as {
    action: string
    createWindow?: (options: object) => unknown
  }
  const contents = answer.createWindow?.({ ...(made && { webContents: made }) })
  return { action: answer.action, contents }
}

class FakeView {
  static all: FakeView[] = []
  static get last() {
    return FakeView.all.at(-1)!
  }
  webContents = new FakeWebContents()
  setBounds = vi.fn()
  setVisible = vi.fn()
  constructor(public options: unknown) {
    const { webContents } = options as { webContents?: FakeWebContents }
    if (webContents) this.webContents = webContents
    FakeView.all.push(this)
  }
}

vi.mock('electron', () => ({ app: {}, WebContentsView: FakeView }))

const {
  register,
  MAX_KEPT,
  endedOnPurpose,
  getPage,
  getTabs,
  onPageArea,
  onPageEvent,
  setHistoryResolver,
} = await import('./main')
const { channels } = await import('./ipc')

function setup() {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const windowListeners = new Map<string, Listener>()
  const uiListeners = new Map<string, Listener>()
  let size = [1000, 700]
  let zoom = 1
  const ctx = {
    window: {
      isDestroyed: () => false,
      getContentSize: () => size,
      setFullScreen: vi.fn(),
      contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
      webContents: {
        focus: vi.fn(),
        getZoomFactor: () => zoom,
        on: (event: string, listener: Listener) => uiListeners.set(event, listener),
      },
      on: (event: string, listener: Listener) => windowListeners.set(event, listener),
      emit: (event: string, ...args: unknown[]) => windowListeners.get(event)!(...args),
    },
    browsingSession: { name: 'browsing' },
    ipc: { handle: (channel: string, fn: never) => handlers.set(channel, fn), send: vi.fn() },
    fileMenu: [] as MenuItemConstructorOptions[],
  }
  FakeView.all = []
  setHistoryResolver(null)
  register(ctx as unknown as MainContext)
  // The first tab is created on the first load; tests that need it before call `tab()`.
  const tab = () => FakeView.all[0] ?? (getTabs()!.create({ activate: true }), FakeView.all[0]!)
  return {
    tab,
    crashChromeUi: () => uiListeners.get('render-process-gone')!({}, { reason: 'crashed' }),
    get page() {
      return tab()
    },
    ctx,
    go: (...args: unknown[]) => handlers.get(channels.go)!(...args),
    call: (channel: string, ...args: unknown[]) => handlers.get(channel)!(...args),
    resize: (width: number, height: number) => {
      size = [width, height]
      windowListeners.get('resize')!()
    },
    setZoom: (factor: number) => {
      zoom = factor
    },
  }
}

describe('a view another feature made', () => {
  const guest = () => {
    const view = new FakeView({})
    return { view: view as never, title: 'Graph', reload: vi.fn(), fake: view }
  }
  it('is a tab, but no web page: no address, no contents, no events', () => {
    const { ctx, call } = setup()
    const events: string[] = []
    const stop = onPageEvent((event) => events.push(event.type))
    const made = guest()
    const id = getTabs()!.createGuest(made)
    getTabs()!.activate(id)
    expect(ctx.window.contentView.addChildView).toHaveBeenCalledWith(made.fake, 0)
    expect(getPage()!.state()).toMatchObject({ url: '', title: 'Graph', guest: true })
    expect(getPage()!.contents()).toBeNull()
    expect(getTabs()!.attended().contents).toBeNull()
    call(channels.reload)
    expect(made.reload).toHaveBeenCalledOnce()
    expect(getTabs()!.load(id, 'https://example.com/', 'typed')).toBe(false)
    expect(events).toEqual(['activated', 'requested'])
    stop()
  })

  it('keeps its tab when an address is opened, and is hidden once its process ended', () => {
    const { go } = setup()
    const made = guest()
    getTabs()!.activate(getTabs()!.createGuest(made))
    getTabs()!.endGuest(made.fake.webContents as never)
    expect(made.fake.setVisible).toHaveBeenLastCalledWith(false)
    go('https://example.com/')
    expect(getTabs()!.ids()).toHaveLength(2)
    expect(getPage()!.contents()).toBe(FakeView.last.webContents)
    expect(made.fake.webContents.close).not.toHaveBeenCalled()
  })
})

describe('another window', () => {
  const open = (app: ReturnType<typeof setup>) => {
    const handlers = new Map<string, (...args: unknown[]) => unknown>()
    const listeners = new Map<string, Listener>()
    const window = {
      getContentSize: () => [600, 400],
      contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
      webContents: { getZoomFactor: () => 1, on: vi.fn() },
      on: (event: string, listener: Listener) => listeners.set(event, listener),
    }
    const send = vi.fn()
    const area = getTabs()!.addWindow(
      window as never,
      { handle: (channel: string, fn: never) => handlers.set(channel, fn), send } as never,
    )
    return {
      ...app,
      area,
      window,
      send,
      focus: () => listeners.get('focus')!(),
      callOwn: (channel: string, ...args: unknown[]) => handlers.get(channel)!(...args),
    }
  }

  it('tells other features the page of every window, and when it changes', () => {
    const app = setup()
    app.go('https://example.com/')
    const views: PageAreaView[] = []
    onPageArea((view) => views.push(view))
    const { area, page, callOwn } = open(app)
    const [main, own] = views as [PageAreaView, PageAreaView]
    expect(views).toHaveLength(2)
    expect(main.contents()).toBe(page.webContents)
    expect(own.contents()).toBeNull()
    const [mainChanged, ownChanged] = [vi.fn(), vi.fn()]
    main.onPageChanged(mainChanged)
    own.onPageChanged(ownChanged)
    area.show(getTabs()!.active()!)
    expect(main.contents()).toBeNull()
    expect(own.contents()).toBe(page.webContents)
    expect(mainChanged).toHaveBeenCalled()
    expect(ownChanged).toHaveBeenCalled()
    // Hidden, or squeezed out by one of the browser's own pages.
    expect(own.inView()).toBe(true)
    callOwn(channels.setInsets, { top: 0, right: 0, bottom: 0, left: 600 })
    expect(own.inView()).toBe(false)
    getPage()!.setHidden(true, 'test')
    expect(main.inView()).toBe(false)
  })

  it('takes the tab’s view from the browser window and gives it a page area of its own', () => {
    const app = setup()
    app.go('https://example.com/')
    const { area, window, callOwn, ctx, page, send } = open(app)
    area.show(getTabs()!.active()!)
    expect(getTabs()!.active()).toBeNull()
    expect(ctx.window.contentView.removeChildView).toHaveBeenCalledWith(page)
    expect(window.contentView.addChildView).toHaveBeenCalledWith(page, 0)
    callOwn(channels.setInsets, { top: 26, right: 0, bottom: 0, left: 200 })
    expect(page.setBounds).toHaveBeenLastCalledWith({ x: 200, y: 26, width: 400, height: 374 })
    expect(send).toHaveBeenLastCalledWith(
      channels.stateChanged,
      expect.objectContaining({ url: 'https://example.com/' }),
    )
    expect(app.call(channels.state)).toMatchObject({ url: '' })
    callOwn(channels.reload)
    expect(page.webContents.reload).toHaveBeenCalledOnce()
    area.release()
    expect(window.contentView.removeChildView).toHaveBeenCalledWith(page)
    expect(page.webContents.close).not.toHaveBeenCalled()
  })

  it('shows a new tab its page opens there, not in the browser window', () => {
    const app = setup()
    app.go('https://example.com/')
    const { area, window } = open(app)
    const second = getTabs()!.create({ url: 'https://b.example/', activate: false })
    const { webContents } = FakeView.last
    area.show(second)
    openFrom(webContents, { url: 'https://c.example/', disposition: 'foreground-tab' })
    expect(window.contentView.addChildView).toHaveBeenLastCalledWith(FakeView.last, 0)
    expect(area.page.contents()).toBe(FakeView.last.webContents)
    expect(getPage()!.contents()).toBe(app.page.webContents)
  })

  it('leaves the browser window’s tab alone: addresses and reload don’t count as asked there', () => {
    const app = setup()
    app.go('https://example.com/')
    const { area, callOwn } = open(app)
    const second = getTabs()!.create({ url: 'https://b.example/', activate: false })
    area.show(second)
    const events: string[] = []
    const stop = onPageEvent((event) => events.push(event.type))
    callOwn(channels.go, 'https://c.example/')
    callOwn(channels.reload)
    stop()
    expect(events).toEqual([])
    expect(getTabs()!.active()).toBe(1)
    expect(app.page.webContents.loadURL).toHaveBeenCalledOnce()
    expect(FakeView.all[1]!.webContents.loadURL).toHaveBeenLastCalledWith(
      'https://c.example/',
      undefined,
    )
  })

  it('reports which page the user looks at when the focus goes to another window', () => {
    const app = setup()
    app.go('https://example.com/')
    const { area, focus, ctx } = open(app)
    const second = getTabs()!.create({ url: 'https://b.example/', activate: false })
    area.show(second)
    const attended: number[] = []
    const stop = onPageEvent((event) => event.type === 'attended' && attended.push(event.tabId))
    expect(getTabs()!.attended().tabId).toBe(1)
    focus()
    expect(getTabs()!.attended().tabId).toBe(second)
    ctx.window.emit('focus')
    focus()
    area.release()
    stop()
    expect(attended).toEqual([second, 1, second, 1])
    expect(getTabs()!.attended().tabId).toBe(1)
  })
})

describe('navigation main', () => {
  beforeEach(() => vi.clearAllMocks())

  it('creates the page view on the browsing session without a preload', () => {
    const { page } = setup()
    const { webPreferences } = page.options as { webPreferences: Record<string, unknown> }
    expect(webPreferences).toMatchObject({ sandbox: true, contextIsolation: true })
    expect(webPreferences['session']).toEqual({ name: 'browsing' })
    expect(webPreferences['preload']).toBeUndefined()
  })

  it('rejects invalid arguments to navigation:go', () => {
    const { go, page, ctx } = setup()
    for (const input of [
      undefined,
      42,
      { url: 'https://example.com' },
      '',
      'javascript:alert(1)',
    ]) {
      expect(() => go(input), String(input)).toThrow(TypeError)
    }
    expect(page.webContents.loadURL).not.toHaveBeenCalled()
    expect(ctx.window.contentView.addChildView).not.toHaveBeenCalled()
  })

  it('loads valid URLs, focuses the page and adds its view once, with no insets yet', () => {
    const { go, page, ctx } = setup()
    go('example.com')
    go('https://example.org/')
    expect(page.webContents.loadURL.mock.calls.map(([url]) => url)).toEqual([
      'https://example.com/',
      'https://example.org/',
    ])
    expect(page.webContents.focus).toHaveBeenCalled()
    expect(ctx.window.contentView.addChildView).toHaveBeenCalledTimes(1)
    expect(page.setBounds).toHaveBeenLastCalledWith({
      x: 0,
      y: 0,
      width: 1000,
      height: 700,
    })
  })

  it('resizes the page view with the window', () => {
    const { go, page, resize } = setup()
    go('example.com')
    resize(800, 500)
    expect(page.setBounds).toHaveBeenLastCalledWith({
      x: 0,
      y: 0,
      width: 800,
      height: 500,
    })
  })

  it('hides and shows the page view without resizing it, and keeps it hidden across tab switches', () => {
    const { go, page, tab } = setup()
    go('example.com')
    page.setBounds.mockClear()
    getPage()!.setHidden(true, 'test')
    expect(page.setVisible).toHaveBeenLastCalledWith(false)
    expect(page.setBounds).not.toHaveBeenCalled()
    const other = getTabs()!.create({ url: 'https://example.org/', activate: true })
    expect(other).not.toBe(getTabs()!.ids()[0])
    expect(FakeView.last.setVisible).toHaveBeenLastCalledWith(false)
    // Hidden until everyone who hid it shows it again.
    getPage()!.setHidden(true, 'other')
    getPage()!.setHidden(false, 'other')
    getPage()!.setHidden(false, 'test')
    expect(FakeView.last.setVisible).toHaveBeenLastCalledWith(true)
    expect(tab()).toBe(page)
  })

  it('blocks page navigations to non-web URLs', () => {
    const { page } = setup()
    for (const event of ['will-navigate', 'will-redirect']) {
      const guard = page.webContents.listeners.get(event)!
      const blocked = { url: 'file:///etc/passwd', preventDefault: vi.fn() }
      const allowed = { url: 'https://example.com/', preventDefault: vi.fn() }
      guard(blocked)
      guard(allowed)
      expect(blocked.preventDefault, event).toHaveBeenCalled()
      expect(allowed.preventDefault, event).not.toHaveBeenCalled()
    }
  })

  it('opens new-window links in a new tab and never creates a window', () => {
    const { page, go, ctx } = setup()
    go('example.com')
    const events: unknown[] = []
    const unsubscribe = onPageEvent((event) => events.push(event))
    const open = (details: object) => openFrom(page.webContents, details)
    const referrer = { url: 'https://example.com/', policy: 'strict-origin-when-cross-origin' }
    // The page Electron gets is the new tab's, so it makes no window of its own.
    expect(
      open({ url: 'https://example.org/a', referrer, disposition: 'foreground-tab' }).contents,
    ).toBe(FakeView.last.webContents)
    const postBody = { data: [], contentType: 'application/x-www-form-urlencoded' }
    expect(
      open({ url: 'https://example.org/form', referrer, postBody, disposition: 'background-tab' })
        .contents,
    ).toBe(FakeView.last.webContents)
    for (const url of ['javascript:alert(1)', 'file:///etc/passwd']) {
      expect(open({ url, referrer, disposition: 'foreground-tab' }), url).toEqual({
        action: 'deny',
      })
    }
    unsubscribe()
    expect(FakeView.all).toHaveLength(3)
    const [, foreground, background] = FakeView.all as [FakeView, FakeView, FakeView]
    expect(foreground.webContents.loadURL.mock.calls).toEqual([
      ['https://example.org/a', { httpReferrer: referrer }],
    ])
    expect(background.webContents.loadURL.mock.calls).toEqual([
      [
        'https://example.org/form',
        {
          httpReferrer: referrer,
          postData: [],
          extraHeaders: 'Content-Type: application/x-www-form-urlencoded',
        },
      ],
    ])
    // Every tab has the same secure web preferences on the browsing session.
    for (const view of FakeView.all) {
      expect(view.options).toEqual(page.options)
    }
    // The foreground tab replaced the first one in the window; the background one wasn't shown.
    expect(ctx.window.contentView.removeChildView).toHaveBeenCalledWith(page)
    expect(ctx.window.contentView.addChildView).toHaveBeenLastCalledWith(foreground, 0)
    expect(getTabs()!.active()).toBe(2)
    expect(events).toEqual([
      { tabId: 2, type: 'opened', openerId: 1, active: true },
      { tabId: 2, type: 'activated', url: 'https://example.com/' },
      { tabId: 3, type: 'opened', openerId: 1, active: false },
    ])
  })

  it('keeps a pop-up linked with its page, and closes its tab when it closes itself', () => {
    const { page, go, ctx } = setup()
    go('example.com')
    const events: unknown[] = []
    const unsubscribe = onPageEvent((event) => events.push(event))
    for (const url of ['https://accounts.example/', 'about:blank']) {
      const made = new FakeWebContents()
      const details = { url, disposition: 'new-window' }
      expect(openFrom(page.webContents, details, made).contents).toBe(made)
      const popup = FakeView.last
      const id = getTabs()!.active()!
      // Chromium loads it: loading it again would cut the link.
      expect(made.loadURL).not.toHaveBeenCalled()
      expect(popup.options).toEqual({ ...(page.options as object), webContents: made })
      expect(ctx.window.contentView.addChildView).toHaveBeenLastCalledWith(popup, 0)

      made.destroyed = true
      made.listeners.get('destroyed')!()
      expect(ctx.window.contentView.removeChildView).toHaveBeenLastCalledWith(popup)
      expect(getTabs()!.ids()).toEqual([1])
      expect(events.at(-1)).toEqual({ tabId: id, type: 'closed', openerId: 1 })
    }
    unsubscribe()
  })

  it('doesn’t report tabs that are closed here, or that end with the app, as closed', () => {
    const { page, go, ctx } = setup()
    go('example.com')
    const second = getTabs()!.create({ activate: false, url: 'example.org' })
    const events: unknown[] = []
    const unsubscribe = onPageEvent((event) => events.push(event))
    getTabs()!.close(second)
    FakeView.last.webContents.listeners.get('destroyed')!()
    ctx.window.isDestroyed = () => true
    page.webContents.listeners.get('destroyed')!()
    unsubscribe()
    expect(events).toEqual([])
    expect(getTabs()!.ids()).toEqual([1])
  })

  it('switches, loads and closes tabs', () => {
    const { go, page, ctx } = setup()
    go('example.com')
    const tabs = getTabs()!
    const second = tabs.create({ activate: false, url: 'example.org' })
    expect(tabs.ids()).toEqual([1, second])
    expect(tabs.active()).toBe(1)
    tabs.activate(second)
    expect(ctx.window.contentView.addChildView).toHaveBeenLastCalledWith(FakeView.all[1], 0)
    expect(getPage()!.contents()).toBe(FakeView.all[1]!.webContents)
    expect(tabs.load(second, 'javascript:alert(1)', 'typed')).toBe(false)
    expect(tabs.load(99, 'example.net', 'typed')).toBe(false)
    expect(tabs.load(second, 'example.net', 'back_forward')).toBe(true)
    tabs.close(second)
    expect(FakeView.all[1]!.webContents.close).toHaveBeenCalled()
    expect(tabs.active()).toBeNull()
    expect(getPage()!.contents()).toBeNull()
    expect(ctx.ipc.send).toHaveBeenLastCalledWith(channels.stateChanged, {
      url: '',
      title: '',
      loading: false,
      canGoBack: false,
      canGoForward: false,
      zoom: 1,
      covered: false,
    })
    tabs.activate(1)
    expect(getPage()!.contents()).toBe(page.webContents)
    page.webContents.urls = ['https://example.com/a', 'https://example.com/b']
    page.webContents.index = 1
    expect(tabs.entries(1)).toEqual({ urls: page.webContents.urls, index: 1 })
    tabs.goToIndex(1, 0)
    expect(page.webContents.navigationHistory.goToIndex).toHaveBeenCalledWith(0)
  })

  it('notices a playing player that Chromium does not hear, until it stops or is left', async () => {
    vi.useFakeTimers()
    const { tab } = setup()
    const { webContents: page } = tab()
    const tabs = getTabs()!
    const id = tabs.active()!
    const heard: unknown[] = []
    const unsubscribe = onPageEvent((event) => event.type === 'audio' && heard.push(event.audible))
    // Playing with its own sound off, which is then turned on without any event.
    page.players = 'playing'
    page.listeners.get('media-started-playing')!()
    await vi.advanceTimersByTimeAsync(10)
    expect(tabs.audio(id)!.audible).toBe(false)
    page.players = 'sounding'
    await vi.advanceTimersByTimeAsync(1500)
    expect(tabs.audio(id)!.audible).toBe(true)
    page.players = 'idle'
    page.listeners.get('media-paused')!()
    await vi.advanceTimersByTimeAsync(10)
    expect(heard).toEqual([true, false])
    // Nothing plays, so nothing is looked at.
    const looked = page.executeJavaScriptInIsolatedWorld.mock.calls.length
    await vi.advanceTimersByTimeAsync(10_000)
    expect(page.executeJavaScriptInIsolatedWorld).toHaveBeenCalledTimes(looked)

    page.players = 'sounding'
    page.listeners.get('media-started-playing')!()
    await vi.advanceTimersByTimeAsync(10)
    page.listeners.get('did-navigate')!({}, 'https://example.com/next', 200)
    expect(heard).toEqual([true, false, true, false])
    unsubscribe()
    vi.useRealTimers()
  })

  it('reports and mutes each tab’s sound', () => {
    const { tab } = setup()
    const page = tab()
    const tabs = getTabs()!
    const id = tabs.active()!
    const events: unknown[] = []
    const unsubscribe = onPageEvent((event) => events.push(event))
    expect(tabs.audio(id)).toEqual({ audible: false, muted: false })
    expect(tabs.audio(999)).toBeNull()

    page.webContents.audible = true
    page.webContents.listeners.get('audio-state-changed')!({ audible: true })
    expect(events).toEqual([{ tabId: id, type: 'audio', audible: true, muted: false }])
    expect(tabs.audio(id)).toEqual({ audible: true, muted: false })

    tabs.setMuted(id, true)
    expect(page.webContents.setAudioMuted).toHaveBeenCalledWith(true)
    expect(events.at(-1)).toEqual({ tabId: id, type: 'audio', audible: true, muted: true })
    expect(tabs.audio(id)).toEqual({ audible: true, muted: true })
    // Unchanged or unknown: nothing happens.
    tabs.setMuted(id, true)
    tabs.setMuted(999, false)
    expect(page.webContents.setAudioMuted).toHaveBeenCalledTimes(1)
    expect(events).toHaveLength(2)
    unsubscribe()
  })

  it('prepares a tab in the background, sized to the page area, holding its events until shown', () => {
    const { tab, call, ctx, resize } = setup()
    tab()
    call(channels.setInsets, { top: 10, right: 300, bottom: 0, left: 0 })
    const tabs = getTabs()!
    expect(tabs.prepare('javascript:alert(1)')).toBeNull()
    const id = tabs.prepare('start.example')!
    const spare = FakeView.last
    expect(spare.webContents.loadURL).toHaveBeenCalledWith('https://start.example/', undefined)
    expect(spare.setBounds).toHaveBeenLastCalledWith({ x: 0, y: 10, width: 700, height: 690 })
    expect(ctx.window.contentView.addChildView).not.toHaveBeenCalled()
    resize(1200, 800)
    expect(spare.setBounds).toHaveBeenLastCalledWith({ x: 0, y: 10, width: 900, height: 790 })

    const events: unknown[] = []
    const unsubscribe = onPageEvent((event) => events.push(event))
    const fire = (name: string, ...args: unknown[]) =>
      spare.webContents.listeners.get(name)!({}, ...args)
    spare.webContents.index = 0
    fire('did-navigate', 'https://start.example/', 200)
    fire('page-title-updated', 'Start')
    expect(tabs.prepared(id)).toBe('loading')
    fire('did-stop-loading')
    expect(tabs.prepared(id)).toBe('loaded')
    expect(events).toEqual([])

    tabs.activate(id)
    expect(ctx.window.contentView.addChildView).toHaveBeenCalledWith(spare, 0)
    expect(events).toEqual([
      { tabId: id, type: 'activated', url: 'https://example.com/' },
      {
        tabId: id,
        type: 'navigated',
        url: 'https://start.example/',
        status: 200,
        transition: 'typed',
        entry: 'new',
      },
      { tabId: id, type: 'title', title: 'Start' },
      { tabId: id, type: 'loaded', url: 'https://example.com/' },
    ])
    expect(tabs.prepared(id)).toBeNull()
    // Shown, it reports as it goes.
    fire('page-title-updated', 'Later')
    expect(events.at(-1)).toEqual({ tabId: id, type: 'title', title: 'Later' })
    tabs.focus(id)
    expect(spare.webContents.focus).toHaveBeenCalled()
    unsubscribe()
  })

  it('marks a prepared tab failed when its load fails or its renderer goes away', () => {
    setup()
    const tabs = getTabs()!
    const failed = tabs.prepare('start.example')!
    FakeView.last.webContents.listeners.get('did-fail-load')!({}, -2, 'failed', '', true)
    FakeView.last.webContents.listeners.get('did-stop-loading')!()
    expect(tabs.prepared(failed)).toBe('failed')
    const gone = tabs.prepare('start.example')!
    FakeView.last.webContents.listeners.get('render-process-gone')!({}, { reason: 'crashed' })
    expect(tabs.prepared(gone)).toBe('failed')
    expect(tabs.prepared(999)).toBeNull()
  })

  it('lets a history resolver decide what back and forward mean', () => {
    const { go, page, ctx } = setup()
    go('example.com')
    const resolver = {
      back: vi.fn(() => true),
      forward: vi.fn(() => false),
      canGoBack: () => false,
      canGoForward: () => true,
    }
    setHistoryResolver(resolver)
    ctx.window.emit('app-command', {}, 'browser-backward')
    ctx.window.emit('app-command', {}, 'browser-forward')
    expect(resolver.back).toHaveBeenCalledWith(1)
    expect(page.webContents.navigationHistory.goBack).not.toHaveBeenCalled()
    expect(page.webContents.navigationHistory.goForward).toHaveBeenCalled()
    page.webContents.listeners.get('page-title-updated')!()
    expect(ctx.ipc.send).toHaveBeenLastCalledWith(
      channels.stateChanged,
      expect.objectContaining({ canGoBack: false, canGoForward: true }),
    )
  })

  it('lays the page view out inside the insets the chrome UI reports', () => {
    const { go, page, call, resize } = setup()
    go('example.com')
    call(channels.setInsets, { top: 120, right: 420, bottom: 2, left: 2 })
    expect(page.setBounds).toHaveBeenLastCalledWith({ x: 2, y: 120, width: 578, height: 578 })
    resize(1200, 800)
    expect(page.setBounds).toHaveBeenLastCalledWith({ x: 2, y: 120, width: 778, height: 678 })
  })

  describe('a page that fills the screen', () => {
    const fullScreen = () => {
      const ui = setup()
      const insets = { top: 40, right: 300, bottom: 0, left: 200 }
      ui.go('example.com')
      ui.call(channels.setInsets, insets)
      const { webContents, setBounds } = ui.page
      webContents.listeners.get('enter-html-full-screen')!()
      ui.resize(1920, 1080)
      // The chrome UI says it again for the larger window.
      ui.call(channels.setInsets, insets)
      webContents.executeJavaScriptInIsolatedWorld.mockClear()
      return { ...ui, insets, webContents, setBounds }
    }
    const everything = { x: 0, y: 0, width: 1920, height: 1080 }
    const area = { x: 200, y: 40, width: 1420, height: 1040 }

    it('covers the whole window until it leaves full screen', () => {
      const { webContents, setBounds } = fullScreen()
      expect(setBounds).toHaveBeenLastCalledWith(everything)
      webContents.listeners.get('leave-html-full-screen')!()
      expect(setBounds).toHaveBeenLastCalledWith(area)
      expect(webContents.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled()
    })

    it('leaves it when the window does, or the chrome UI makes room for something', () => {
      for (const leave of [
        ({ ctx }: ReturnType<typeof fullScreen>) => ctx.window.emit('leave-full-screen'),
        ({ call, insets }: ReturnType<typeof fullScreen>) =>
          call(channels.setInsets, { ...insets, bottom: 34 }),
      ]) {
        const ui = fullScreen()
        leave(ui)
        expect(ui.setBounds).not.toHaveBeenLastCalledWith(everything)
        expect(ui.webContents.executeJavaScriptInIsolatedWorld).toHaveBeenCalledOnce()
      }
    })

    it('leaves it when another tab is shown, and takes the window back when its tab closes', () => {
      const left = fullScreen()
      getTabs()!.create({ activate: true })
      expect(left.webContents.executeJavaScriptInIsolatedWorld).toHaveBeenCalledOnce()

      const { ctx } = fullScreen()
      getTabs()!.close(getTabs()!.active()!)
      expect(ctx.window.setFullScreen).toHaveBeenCalledExactlyOnceWith(false)
    })
  })

  it('zooms the page a step at a time, tells every window, and rejects other steps', () => {
    const app = setup()
    app.go('https://example.com/')
    const zoom = () => getPage()!.state().zoom
    app.call(channels.zoom, 1)
    expect(zoom()).toBe(1.1)
    expect(app.ctx.ipc.send).toHaveBeenLastCalledWith(
      channels.stateChanged,
      expect.objectContaining({ zoom: 1.1 }),
    )
    getPage()!.zoom(1)
    expect(zoom()).toBe(1.25)
    app.call(channels.zoom, -1)
    expect(zoom()).toBe(1.1)
    app.call(channels.zoom, 0)
    expect(zoom()).toBe(1)
    // Ctrl+mouse wheel is told of too.
    app.page.webContents.listeners.get('zoom-changed')!({}, 'in')
    expect(app.ctx.ipc.send).toHaveBeenLastCalledWith(
      channels.stateChanged,
      expect.objectContaining({ zoom: 1.1 }),
    )
    for (const bad of [undefined, 2, '1', NaN]) {
      expect(() => app.call(channels.zoom, bad)).toThrow(TypeError)
    }
  })

  it('tells when the chrome UI has the page’s place', () => {
    const app = setup()
    app.go('https://example.com/')
    const covered = () => {
      const [channel, state] = app.ctx.ipc.send.mock.lastCall!
      expect(channel).toBe(channels.stateChanged)
      return (state as { covered: boolean }).covered
    }
    getPage()!.setHidden(true, 'stacks')
    expect(covered()).toBe(true)
    getPage()!.setHidden(false, 'stacks')
    expect(covered()).toBe(false)
    // A page of the browser's own leaves the page no room.
    app.call(channels.setInsets, { top: 40, right: 0, bottom: 0, left: 1000 })
    expect(covered()).toBe(true)
    app.call(channels.setInsets, { top: 40, right: 0, bottom: 0, left: 0 })
    expect(covered()).toBe(false)
    const told = app.ctx.ipc.send.mock.calls.length
    app.call(channels.setInsets, { top: 40, right: 300, bottom: 0, left: 0 })
    expect(app.ctx.ipc.send).toHaveBeenCalledTimes(told)
  })

  it('scales the insets by the chrome UI zoom, so the page view meets a zoomed panel', () => {
    const { go, page, call, setZoom } = setup()
    go('example.com')
    setZoom(0.5)
    call(channels.setInsets, { top: 0, right: 400, bottom: 0, left: 0 })
    expect(page.setBounds).toHaveBeenLastCalledWith({ x: 0, y: 0, width: 800, height: 700 })
    setZoom(1.25)
    call(channels.setInsets, { top: 0, right: 400, bottom: 0, left: 3 })
    expect(page.setBounds).toHaveBeenLastCalledWith({ x: 4, y: 0, width: 496, height: 700 })
  })

  it('rejects invalid insets', () => {
    const { call } = setup()
    for (const insets of [
      null,
      { top: 1, right: 0, bottom: 0 },
      { top: -1, right: 0, bottom: 0, left: 0 },
      { top: 5000, right: 0, bottom: 0, left: 0 },
      { top: '1', right: 0, bottom: 0, left: 0 },
    ]) {
      expect(() => call(channels.setInsets, insets), JSON.stringify(insets)).toThrow(TypeError)
    }
  })

  it('reports page state to the chrome UI and does nothing before a page is loaded', () => {
    const { go, page, ctx, call } = setup()
    call(channels.back)
    expect(page.webContents.navigationHistory.goBack).not.toHaveBeenCalled()
    expect(getPage()!.state()).toEqual({
      url: '',
      title: '',
      loading: false,
      canGoBack: false,
      canGoForward: false,
      zoom: 1,
      covered: false,
    })
    go('example.com')
    page.webContents.listeners.get('page-title-updated')!()
    expect(ctx.ipc.send).toHaveBeenLastCalledWith(channels.stateChanged, {
      url: 'https://example.com/',
      title: 'Example',
      loading: false,
      canGoBack: true,
      canGoForward: false,
      zoom: 1,
      covered: false,
    })
    expect(call(channels.state)).toMatchObject({ url: 'https://example.com/', title: 'Example' })
    call(channels.back)
    call(channels.reload)
    expect(page.webContents.navigationHistory.goBack).toHaveBeenCalled()
    expect(page.webContents.reload).toHaveBeenCalled()
  })

  it('exports page controls that only load web addresses', () => {
    const { page } = setup()
    const controls = getPage()!
    expect(controls.contents()).toBeNull()
    expect(controls.load('javascript:alert(1)')).toBeNull()
    expect(controls.load('example.org')).toBe('https://example.org/')
    expect(page.webContents.loadURL).toHaveBeenCalledWith('https://example.org/', undefined)
    expect(controls.contents()).toBe(page.webContents)
  })

  it('waits for the page to stop loading, or for the timeout', async () => {
    vi.useFakeTimers()
    try {
      const { page } = setup()
      const controls = getPage()!
      controls.load('example.com')
      page.webContents.loading = true
      let done = false
      void controls.waitForLoad(5000).then(() => (done = true))
      await vi.advanceTimersByTimeAsync(100)
      expect(done).toBe(false)
      page.webContents.listeners.get('did-stop-loading')!()
      await vi.advanceTimersByTimeAsync(0)
      expect(done).toBe(true)

      let timedOut = false
      void controls.waitForLoad(5000).then(() => (timedOut = true))
      await vi.advanceTimersByTimeAsync(5000)
      expect(timedOut).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('tells other features how each navigation started', () => {
    const { go, page } = setup()
    const events: unknown[] = []
    let requested = 0
    const unsubscribe = onPageEvent((event) => {
      if (event.type === 'requested') requested++
      else events.push(event)
    })
    const fire = (name: string, ...args: unknown[]) =>
      page.webContents.listeners.get(name)!({}, ...args)

    const contents = page.webContents
    go('example.com')
    contents.index = 0
    fire('did-navigate', 'https://example.com/', 200)
    contents.index = 1
    fire('did-navigate', 'https://example.com/next', 200)
    getPage()!.back()
    contents.index = 0
    fire('did-navigate', 'https://example.com/', 200)
    getPage()!.reload()
    fire('did-navigate', 'https://example.com/', 200)
    getPage()!.load('example.org')
    fire('did-fail-load', -105, 'NAME_NOT_RESOLVED', 'https://example.org/', true)
    contents.index = 1
    fire('did-navigate', 'https://example.com/clicked', 404)
    // history.back() from the page script: no pending transition, but the index went back.
    contents.index = 0
    fire('did-navigate', 'https://example.com/', 200)
    fire('page-title-updated', 'Clicked')
    fire('did-stop-loading')
    unsubscribe()
    fire('did-navigate', 'https://example.com/ignored', 200)

    const nav = (url: string, status: number, transition: string, entry: string) => ({
      tabId: 1,
      type: 'navigated',
      url,
      status,
      transition,
      entry,
    })
    // Not for the link: that is the page's own doing.
    expect(requested).toBe(4)
    expect(events).toEqual([
      nav('https://example.com/', 200, 'typed', 'new'),
      nav('https://example.com/next', 200, 'link', 'new'),
      nav('https://example.com/', 200, 'back_forward', 'back'),
      nav('https://example.com/', 200, 'reload', 'replaced'),
      { tabId: 1, type: 'failed' },
      nav('https://example.com/clicked', 404, 'link', 'new'),
      nav('https://example.com/', 200, 'back_forward', 'back'),
      { tabId: 1, type: 'title', title: 'Clicked' },
      { tabId: 1, type: 'loaded', url: 'https://example.com/' },
    ])
  })

  it('reports in-page navigations of the main frame with the time since user input', () => {
    vi.useFakeTimers({ now: 1_000_000 })
    const { go, page } = setup()
    const events: unknown[] = []
    const unsubscribe = onPageEvent((event) => {
      if (event.type !== 'requested') events.push(event)
    })
    const fire = (name: string, ...args: unknown[]) =>
      page.webContents.listeners.get(name)!({}, ...args)
    go('example.com')

    page.webContents.index = 0
    fire('did-navigate-in-page', 'https://example.com/#a', true)
    fire('input-event', { type: 'mouseWheel' })
    fire('did-navigate-in-page', 'https://example.com/?page=2', true)
    page.webContents.index = 1
    fire('input-event', { type: 'mouseDown' })
    vi.advanceTimersByTime(1500)
    fire('did-navigate-in-page', 'https://example.com/item/1', true)
    fire('did-navigate-in-page', 'https://ads.example/frame', false)
    unsubscribe()
    vi.useRealTimers()

    expect(events).toEqual([
      {
        tabId: 1,
        type: 'navigated-in-page',
        url: 'https://example.com/#a',
        sinceInputMs: null,
        entry: 'new',
      },
      {
        tabId: 1,
        type: 'navigated-in-page',
        url: 'https://example.com/?page=2',
        sinceInputMs: null,
        entry: 'replaced',
      },
      {
        tabId: 1,
        type: 'navigated-in-page',
        url: 'https://example.com/item/1',
        sinceInputMs: 1500,
        entry: 'new',
      },
    ])
  })
})

describe('pages that fail', () => {
  const state = (app: ReturnType<typeof setup>) => app.call(channels.state) as NavigationState
  const fire = (app: ReturnType<typeof setup>, event: string, ...args: unknown[]) =>
    app.page.webContents.listeners.get(event)!({}, ...args)
  const opened = () => {
    const app = setup()
    app.go('https://example.com/')
    app.page.webContents.index = 0
    fire(app, 'did-navigate', 'https://example.com/', 200)
    return app
  }

  it('hides a page that failed to load and says why, until a page commits', () => {
    const app = opened()
    app.page.webContents.isFocused.mockReturnValue(true)
    fire(app, 'did-fail-load', -105, 'ERR_NAME_NOT_RESOLVED', 'https://nowhere.example/', true)
    expect(state(app).problem).toEqual({
      kind: 'load',
      url: 'https://nowhere.example/',
      code: -105,
      error: 'ERR_NAME_NOT_RESOLVED',
    })
    expect(app.page.setVisible).toHaveBeenLastCalledWith(false)
    expect(app.ctx.window.webContents.focus).toHaveBeenCalled()
    getPage()!.setHidden(true, 'prompt')
    getPage()!.setHidden(false, 'prompt')
    expect(app.page.setVisible).toHaveBeenLastCalledWith(false)
    app.call(channels.retry)
    expect(app.page.webContents.reload).toHaveBeenCalledOnce()
    expect(state(app).problem).toBeDefined()
    fire(app, 'did-navigate', 'https://nowhere.example/', 200)
    expect(state(app).problem).toBeUndefined()
    expect(app.page.setVisible).toHaveBeenLastCalledWith(true)
  })

  it('shows nothing for stopped loads and failed frames', () => {
    const app = opened()
    fire(app, 'did-fail-load', -3, 'ERR_ABORTED', 'https://a.example/', true)
    fire(app, 'did-fail-load', -105, 'ERR_NAME_NOT_RESOLVED', 'https://ad.example/', false)
    expect(state(app).problem).toBeUndefined()
  })

  it('goes back from a failed load to the page before it, without asking the resolver', () => {
    const app = opened()
    const back = vi.fn(() => true)
    setHistoryResolver({
      back,
      forward: () => true,
      canGoBack: () => false,
      canGoForward: () => false,
    })
    const { webContents } = app.page
    webContents.index = 1
    fire(app, 'did-fail-load', -102, 'ERR_CONNECTION_REFUSED', 'https://b.example/', true)
    expect(state(app).canGoBack).toBe(true)
    app.call(channels.back)
    expect(webContents.navigationHistory.goToIndex).toHaveBeenCalledWith(0)
    webContents.index = 0
    fire(app, 'did-navigate', 'https://example.com/', 200)
    expect(state(app).canGoBack).toBe(false)
    app.call(channels.back)
    expect(back).toHaveBeenCalledOnce()
  })

  it('says that a page crashed, but not that it ended normally', () => {
    const app = opened()
    fire(app, 'render-process-gone', { reason: 'clean-exit' })
    expect(state(app).problem).toBeUndefined()
    fire(app, 'render-process-gone', { reason: 'oom' })
    expect(state(app).problem).toMatchObject({ kind: 'crashed' })
  })

  it('keeps an unresponsive page in view until it reacts, the user waits or reloads', () => {
    vi.useFakeTimers()
    try {
      const app = opened()
      fire(app, 'unresponsive')
      expect(state(app).problem?.kind).toBe('unresponsive')
      expect(app.page.setVisible).toHaveBeenLastCalledWith(true)
      fire(app, 'responsive')
      // Not inside the event: the browser would crash (see main.ts).
      expect(state(app).problem?.kind).toBe('unresponsive')
      vi.advanceTimersByTime(0)
      expect(state(app).problem).toBeUndefined()
      fire(app, 'unresponsive')
      app.call(channels.wait)
      expect(state(app).problem).toBeUndefined()
      fire(app, 'unresponsive')
      app.call(channels.retry)
      expect(app.page.webContents.forcefullyCrashRenderer).toHaveBeenCalledOnce()
      expect(app.page.webContents.reload).not.toHaveBeenCalled()
      fire(app, 'render-process-gone', { reason: 'crashed' })
      expect(endedOnPurpose(app.page.webContents as never)).toBe(true)
      vi.advanceTimersByTime(0)
      expect(app.page.webContents.reload).toHaveBeenCalledOnce()
      expect(endedOnPurpose(app.page.webContents as never)).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('ends a stuck page the user leaves, and goes on to the address', async () => {
    vi.useFakeTimers()
    try {
      const app = opened()
      const { webContents } = app.page
      webContents.mainFrame.executeJavaScript.mockReturnValueOnce(new Promise(() => {}))
      app.go('https://next.example/')
      const next = FakeView.last.webContents
      expect(next.loadURL).toHaveBeenCalledWith('https://next.example/', undefined)
      await vi.advanceTimersByTimeAsync(2500)
      // It isn't kept: a loop would go on for nothing.
      expect(webContents.forcefullyCrashRenderer).toHaveBeenCalledOnce()
      expect(endedOnPurpose(webContents as never)).toBe(true)
      fire(app, 'render-process-gone', { reason: 'crashed' })
      await vi.advanceTimersByTimeAsync(0)
      expect(webContents.close).toHaveBeenCalled()
      expect(state(app).problem).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('starts again when the new page waits for the stuck one’s process', async () => {
    vi.useFakeTimers()
    try {
      const app = opened()
      app.go('https://next.example/')
      const next = FakeView.last.webContents
      next.mainFrame.executeJavaScript.mockReturnValueOnce(new Promise(() => {}))
      await vi.advanceTimersByTimeAsync(4000)
      expect(next.forcefullyCrashRenderer).toHaveBeenCalledOnce()
      next.listeners.get('render-process-gone')!({}, { reason: 'crashed' })
      await vi.advanceTimersByTimeAsync(0)
      expect(next.loadURL).toHaveBeenCalledTimes(2)
      expect(state(app).problem).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('never ends a page that answers (a slow server) or whose navigation arrived', async () => {
    vi.useFakeTimers()
    try {
      const app = opened()
      const { webContents } = app.page
      app.go('https://slow.example/')
      const slow = FakeView.last.webContents
      await vi.advanceTimersByTimeAsync(60_000)
      expect(slow.mainFrame.executeJavaScript).toHaveBeenCalledOnce()
      app.go('https://fast.example/')
      const fast = FakeView.last.webContents
      fast.mainFrame.executeJavaScript.mockReturnValue(new Promise(() => {}))
      await vi.advanceTimersByTimeAsync(2000)
      fast.index = 0
      fast.listeners.get('did-navigate')!({}, 'https://fast.example/', 200)
      await vi.advanceTimersByTimeAsync(60_000)
      for (const contents of [webContents, slow, fast]) {
        expect(contents.forcefullyCrashRenderer).not.toHaveBeenCalled()
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows the page again when the chrome UI that hid it crashed', () => {
    const app = opened()
    getPage()!.setHidden(true, 'stacks')
    app.crashChromeUi()
    expect(app.page.setVisible).toHaveBeenLastCalledWith(true)
  })
})

describe('pages of a tab kept loaded', () => {
  const fire = (view: FakeView, event: string, ...args: unknown[]) =>
    view.webContents.listeners.get(event)?.({}, ...args)
  const arrive = (view: FakeView, url: string) => {
    view.webContents.index = 0
    view.webContents.getURL = () => url
    fire(view, 'did-navigate', url, 200)
  }
  const at = (n: number) => `https://example.com/${n}`
  /** The browser window's tab after `count` pages were opened in it one after the other. */
  const opened = (count: number) => {
    const app = setup()
    const events: string[] = []
    const stop = onPageEvent((event) => events.push(event.type))
    const views = Array.from({ length: count }, (_, n) => {
      app.go(at(n))
      const view = FakeView.last
      arrive(view, at(n))
      getTabs()!.name(1, n)
      return view
    })
    return { app, views, events, stop }
  }
  const shown = () => getPage()!.contents()

  it('opens an address in a new page, and shows the one before until that arrives', () => {
    const { app, views } = opened(1)
    app.go(at(1))
    const { contentView } = app.ctx.window
    expect(FakeView.last).not.toBe(views[0])
    expect(contentView.removeChildView).not.toHaveBeenCalled()
    arrive(FakeView.last, at(1))
    expect(contentView.removeChildView).toHaveBeenCalledWith(views[0])
    expect(contentView.addChildView).toHaveBeenLastCalledWith(FakeView.last, 0)
    expect(views[0]!.webContents.close).not.toHaveBeenCalled()
    // The same address again, or a place in the page, stays in it.
    const count = FakeView.all.length
    app.go(`${at(1)}#part`)
    expect(FakeView.all).toHaveLength(count)
  })

  it('shows a kept page without loading it, and tells it like a navigation', () => {
    const { views, events, stop } = opened(2)
    events.length = 0
    expect(getTabs()!.showKept(1, 0)).toBe(true)
    expect(shown()).toBe(views[0]!.webContents)
    expect(events).toEqual(['navigated', 'title', 'loaded'])
    expect(views[0]!.webContents.loadURL).toHaveBeenCalledOnce()
    expect(views[0]!.webContents.reload).not.toHaveBeenCalled()
    expect(getTabs()!.showKept(1, 0)).toBe(true)
    expect(getTabs()!.showKept(1, 7)).toBe(false)
    // What happens in the page left isn't the tab's business.
    events.length = 0
    fire(views[1]!, 'page-title-updated', 'Behind')
    fire(views[1]!, 'did-navigate-in-page', at(9), true)
    expect(events).toEqual([])
    stop()
  })

  it('ends what fills the screen when another page of the tab is shown', () => {
    const { views } = opened(2)
    fire(views[1]!, 'enter-html-full-screen')
    getTabs()!.showKept(1, 0)
    const scripts = JSON.stringify(
      views[1]!.webContents.executeJavaScriptInIsolatedWorld.mock.calls,
    )
    expect(scripts).toContain('document.exitFullscreen()')
  })

  it('closes the page left longest ago beyond the limit, one that plays sound last', () => {
    const { views } = opened(MAX_KEPT + 1)
    const closed = () => views.filter((view) => view.webContents.close.mock.calls.length > 0)
    expect(closed()).toEqual([])
    views[0]!.webContents.audible = true
    getTabs()!.load(1, at(50), 'typed')
    expect(closed()).toEqual([])
    arrive(FakeView.last, at(50))
    expect(closed()).toEqual([views[1]])
    expect(getTabs()!.showKept(1, 1)).toBe(false)
  })

  it('closes kept pages that are no longer wanted, and all with the tab', () => {
    const { views } = opened(4)
    getTabs()!.keepOnly(1, (name) => name !== 1)
    expect(views[1]!.webContents.close).toHaveBeenCalled()
    // The page shown takes the name of a kept one: a fresh load of the same address.
    getTabs()!.name(1, 0)
    expect(views[0]!.webContents.close).toHaveBeenCalled()
    expect(views[2]!.webContents.close).not.toHaveBeenCalled()
    getTabs()!.close(1)
    for (const view of views) expect(view.webContents.close).toHaveBeenCalled()
  })

  it('drops a kept page that crashed, without a word about it', async () => {
    const { app, views } = opened(2)
    fire(views[0]!, 'render-process-gone', { reason: 'oom' })
    await new Promise((resolve) => setTimeout(resolve))
    expect(getTabs()!.showKept(1, 0)).toBe(false)
    expect((app.call(channels.state) as NavigationState).problem).toBeUndefined()
  })

  it('hears and mutes the kept pages too, also those that come later', () => {
    const { app, views } = opened(2)
    views[0]!.webContents.audible = true
    expect(getTabs()!.audio(1)).toEqual({ audible: true, muted: false, kept: 0 })
    getTabs()!.setMuted(1, true)
    for (const view of views) expect(view.webContents.muted).toBe(true)
    app.go(at(5))
    expect(FakeView.last.webContents.muted).toBe(true)
  })

  it('goes back to the page before when nothing comes of the new one', async () => {
    const { app, views } = opened(1)
    app.go(at(1))
    const download = FakeView.last
    fire(download, 'did-stop-loading')
    await new Promise((resolve) => setTimeout(resolve))
    expect(shown()).toBe(views[0]!.webContents)
    expect(download.webContents.close).toHaveBeenCalled()
    // A failed one says so; back leads to the page before.
    app.go(at(2))
    fire(FakeView.last, 'did-fail-load', -105, 'ERR_NAME_NOT_RESOLVED', at(2), true)
    expect(app.call(channels.state)).toMatchObject({ problem: { kind: 'load' }, canGoBack: true })
    app.call(channels.back)
    expect(shown()).toBe(views[0]!.webContents)
  })

  it('moves within a document in place, and opens another entry in a new page', () => {
    const { views } = opened(1)
    const { webContents } = views[0]!
    webContents.index = 1
    webContents.urls = [at(0), at(1), at(2)]
    fire(views[0]!, 'did-navigate-in-page', at(1), true)
    getTabs()!.goToIndex(1, 0)
    expect(webContents.navigationHistory.goToIndex).toHaveBeenCalledWith(0)
    webContents.index = 2
    fire(views[0]!, 'did-navigate', at(2), 200)
    getTabs()!.goToIndex(1, 0)
    expect(webContents.navigationHistory.goToIndex).toHaveBeenCalledOnce()
    expect(FakeView.last.webContents.navigationHistory.restore).toHaveBeenCalledWith({
      entries: webContents.navigationHistory.getAllEntries(),
      index: 0,
    })
  })

  it('gives a clicked link a page in the same tab; a page’s own window request stays one', () => {
    const { views, events, stop } = opened(1)
    const { webContents } = views[0]!
    fire(views[0]!, 'dom-ready')
    const scripts = webContents.executeJavaScriptInIsolatedWorld.mock.calls as unknown[][]
    const { code } = (scripts.at(-1)![1] as { code: string }[])[0]!
    const word = /antimony-[\da-f-]{36}/.exec(code)![0]
    events.length = 0
    const made = new FakeWebContents()
    const features = `popup=0,${word}=1`
    const { contents } = openFrom(webContents, { url: at(1), features }, made)
    expect(contents).toBe(made)
    // Chromium loads it, with the link's own request.
    expect(made.loadURL).not.toHaveBeenCalled()
    expect(getTabs()!.ids()).toEqual([1])
    expect(shown()).toBe(made)
    arrive(FakeView.last, at(1))
    expect(events).toEqual(['navigated'])
    expect(openFrom(webContents, { url: at(2), features }).action).toBe('deny')
    expect(openFrom(made, { url: 'file:///etc/passwd', features }).action).toBe('deny')
    const back = vi.fn(() => true)
    const no = () => false
    setHistoryResolver({ back, forward: no, canGoBack: no, canGoForward: no })
    const asked = { url: 'about:blank', features: `popup=0,${word}=back` }
    expect(openFrom(made, asked).action).toBe('deny')
    expect(back).toHaveBeenCalledWith(1)
    openFrom(made, { url: at(3), features: 'popup' })
    expect(getTabs()!.ids()).toEqual([1, 2])
    stop()
  })
})
