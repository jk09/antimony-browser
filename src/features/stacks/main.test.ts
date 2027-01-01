import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow, MenuItemConstructorOptions } from 'electron'
import type { MainContext } from '../../app/main/features'
import type { HistoryResolver, PageControls, PageEvent, TabControls } from '../navigation/main'
import type { StackPort } from '../agent/main'
import type {
  IndexedStack,
  RecordedPage,
  RecordedStack,
  StackCover,
  StackPages,
  StacksState,
  SystemState,
} from './ipc'

let userData = ''
const quitListeners: (() => void)[] = []
/** The work area of the only screen. */
const workArea = { x: 0, y: 0, width: 1920, height: 1040 }
vi.mock('electron', () => ({
  screen: { getDisplayMatching: () => ({ workArea }) },
  app: {
    getPath: () => userData,
    on: (event: string, listener: () => void) => {
      if (event === 'will-quit') quitListeners.push(listener)
    },
  },
}))

/** Tabs without pages: records what stacks asks for; tests fire the page events. */
class FakeTabs implements TabControls {
  activeId: number | null = null
  next = 1
  open = new Set<number>()
  history = new Map<number, { urls: string[]; index: number }>()
  calls: string[] = []
  active = () => this.activeId
  ids = () => [...this.open]
  attended = () => ({ tabId: this.activeId, contents: null, window: {} as BrowserWindow })
  idOf = () => null
  addWindow = () => ({
    page: { setHidden: setHiddenIn, contents: () => pageContents } as unknown as PageControls,
    show: (id: number) => {
      this.calls.push(`window ${id}`)
      if (this.activeId === id) this.activeId = null
    },
    release: () => {
      this.calls.push('release')
    },
  })
  create = ({ url, activate }: { url?: string; activate: boolean }) => {
    const id = this.next++
    this.open.add(id)
    this.calls.push(`create ${id}${url ? ` ${url}` : ''}${activate ? ' active' : ''}`)
    if (activate) this.activate(id)
    return id
  }
  createGuest = ({ title }: { title: string }) => {
    const id = this.next++
    this.open.add(id)
    this.calls.push(`guest ${id} ${title}`)
    return id
  }
  endGuest = () => {}
  activate = (id: number | null) => {
    this.activeId = id
    if (id !== null) this.preparedTabs.delete(id)
    if (id !== null) fire({ tabId: id, type: 'activated', url: '' })
  }
  close = (id: number) => {
    this.calls.push(`close ${id}`)
    this.open.delete(id)
    if (this.activeId === id) this.activeId = null
  }
  load = (id: number, url: string) => {
    this.calls.push(`load ${id} ${url}`)
    return true
  }
  entries = (id: number) => this.history.get(id) ?? { urls: [], index: -1 }
  goToIndex = (id: number, index: number) => {
    this.calls.push(`goToIndex ${id} ${index}`)
  }
  /** The pages kept in each tab by name; the last one named is the one shown. */
  kept = new Map<number, number[]>()
  name = (id: number, name: number) => {
    this.kept.set(id, [...(this.kept.get(id) ?? []).filter((other) => other !== name), name])
  }
  /** Names of pages that are still loaded, as far as a test says so. */
  loaded = new Set<number>()
  showKept = (id: number, name: number) => {
    if (!this.loaded.has(name) || !this.kept.get(id)?.includes(name)) return false
    this.calls.push(`showKept ${id} ${name}`)
    return true
  }
  keepOnly = (id: number, wanted: (name: number) => boolean) => {
    this.kept.set(id, (this.kept.get(id) ?? []).filter(wanted))
  }
  /** Prepared tabs' load state, until activated. */
  preparedTabs = new Map<number, 'loading' | 'loaded' | 'failed'>()
  focused: number[] = []
  prepare = (url: string) => {
    const id = this.next++
    this.open.add(id)
    this.preparedTabs.set(id, 'loading')
    this.calls.push(`prepare ${id} ${url}`)
    return id
  }
  prepared = (id: number) => this.preparedTabs.get(id) ?? null
  focus = (id: number) => {
    this.focused.push(id)
  }
  sound = new Map<number, { audible: boolean; muted: boolean; kept?: number }>()
  audio = (id: number) =>
    this.open.has(id) ? (this.sound.get(id) ?? { audible: false, muted: false }) : null
  setMuted = (id: number, muted: boolean) => {
    this.calls.push(`setMuted ${id} ${muted}`)
  }
}

/** The page view of a stack's own window. */
const setHiddenIn = vi.fn()
let tabs = new FakeTabs()
let pageListener: ((event: PageEvent) => void) | null = null
let resolver: HistoryResolver | null = null
let deletedListener: ((key: string) => void) | null = null
let clearedListener: ((all: boolean) => void) | null = null
const fire = (event: PageEvent) => pageListener?.(event)

const setHidden = vi.fn()
/** The page's WebContents, as far as the overview's picture needs it. */
let pageContents: { capturePage: () => Promise<unknown> } | null = null
vi.mock('../navigation/main', () => ({
  getPage: () => ({ setHidden, contents: () => pageContents }),
  getTabs: () => tabs,
  onPageEvent: (listener: (event: PageEvent) => void) => {
    pageListener = listener
    return () => {}
  },
  setHistoryResolver: (value: HistoryResolver) => {
    resolver = value
  },
}))
let portOf: ((window: unknown) => StackPort) | null = null
/** The browser window's. */
let stackPort: StackPort | null = null
let runStarted: ((window: unknown) => void) | null = null
let startRun: (() => void) | null = null
const complete = vi.fn<(request: { system: string; text: string }) => Promise<{ text: string }>>()
vi.mock('../../app/main/language', () => ({ browserLanguage: () => 'English' }))
vi.mock('../agent/main', () => ({
  complete: (request: { system: string; text: string }) => complete(request),
  onRunStart: (listener: (window: unknown) => void) => {
    runStarted = listener
  },
  provideStacks: (value: (window: unknown) => StackPort) => {
    portOf = value
  },
}))

vi.mock('../history/main', () => ({
  onHistoryCleared: (listener: (all: boolean) => void) => {
    clearedListener = listener
    return () => {}
  },
  onPageDeleted: (listener: (key: string) => void) => {
    deletedListener = listener
    return () => {}
  },
  onPageMoved: () => () => {},
  pageKey: (url: string) => url,
  pageTopics: (keys: string[]) => keys.map((key) => `about ${key}`),
  pagePicture: (key: string) => (key.endsWith('/bare') ? null : `picture of ${key}`),
}))

const { register, importStacks, focusSystemPage, getScriptTabs, provideScriptWaker } =
  await import('./main')
const { channels } = await import('./ipc')

/** A stack's own window, as `openWindow` gives it. */
function fakeWindow(shared: Map<string, (...args: unknown[]) => unknown>) {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const listeners = new Map<string, () => void>()
  const window = {
    on: (event: string, listener: () => void) => listeners.set(event, listener),
    once: (event: string, listener: () => void) => listeners.set(event, listener),
    webContents: { on: () => {}, focus: () => {}, setWindowOpenHandler: () => {} },
    close: vi.fn(() => listeners.get('close')!()),
    isFocused: vi.fn(() => false),
    isMinimized: () => false,
    isMaximized: () => false,
    isFullScreen: () => false,
    getBounds: () => ({ x: 0, y: 0, width: 1280, height: 800 }),
    getContentBounds: () => ({ x: 0, y: 30, width: 1280, height: 770 }),
    setBounds: vi.fn(),
    show: () => {},
    focus: vi.fn(),
  }
  return {
    window,
    /** The window is drawn and appears. */
    appear: () => listeners.get('show')?.(),
    ipc: { handle: (channel: string, fn: never) => handlers.set(channel, fn), send: vi.fn() },
    load: vi.fn(),
    call: (channel: string, ...args: unknown[]) =>
      (handlers.get(channel) ?? shared.get(channel))!(...args),
    channels: () => [...handlers.keys()],
  }
}

/**
 * Registers stacks on `dir`. A fresh directory gets a stacks.json with `home` (none by default,
 * so nothing opens at start); 'default' writes no file, as on a first run.
 */
function setup(dir?: string, home: string | null = null) {
  if (dir === undefined) {
    dir = mkdtempSync(join(tmpdir(), 'antimony-stacks-'))
    if (home !== 'default') {
      writeFileSync(
        join(dir, 'stacks.json'),
        JSON.stringify({ version: 2, current: null, stacks: [], home }),
      )
    }
  }
  userData = dir
  tabs = new FakeTabs()
  quitListeners.length = 0
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const send = vi.fn()
  const fileMenu: MenuItemConstructorOptions[] = []
  let onInput: ((event: { preventDefault(): void }, input: object) => void) | null = null
  const focusUi = vi.fn()
  setHidden.mockClear()
  pageContents = null
  const shared = new Map<string, (...args: unknown[]) => unknown>()
  const extra = fakeWindow(shared)
  /** Every window opened, the first one being `extra`. */
  const extras: ReturnType<typeof fakeWindow>[] = []
  const main = {
    on: () => {},
    isMinimized: () => false,
    show: () => {},
    focus: vi.fn(),
    getBounds: () => ({ x: 0, y: 0, width: 1280, height: 800 }),
    webContents: {
      setWindowOpenHandler: () => {},
      focus: focusUi,
      on: (_: string, listener: typeof onInput) => (onInput = listener),
    },
  }
  register({
    openWindow: () => {
      extras.push(extras.length === 0 ? extra : fakeWindow(shared))
      return extras.at(-1)!
    },
    window: main,
    browsingSession: {},
    fileMenu,
    ipc: { handle: (channel: string, fn: never) => handlers.set(channel, fn), send },
    everyWindow: { handle: (channel: string, fn: never) => shared.set(channel, fn), send },
  } as unknown as MainContext)
  stackPort = portOf!(main)
  startRun = () => runStarted!(main)
  /** Presses Ctrl/Cmd+`key` in the chrome UI; returns whether the key was taken. */
  const press = (key: string, input: object = {}) => {
    const preventDefault = vi.fn()
    onInput!(
      { preventDefault },
      {
        type: 'keyDown',
        key,
        code: '',
        control: process.platform !== 'darwin',
        meta: process.platform === 'darwin',
        alt: false,
        shift: false,
        isAutoRepeat: false,
        ...input,
      },
    )
    return preventDefault.mock.calls.length > 0
  }
  const call = (channel: string, ...args: unknown[]) =>
    (handlers.get(channel) ?? shared.get(channel))!(...args)
  const state = () => call(channels.state) as StacksState
  const nav = (tabId: number, url: string, entry: 'new' | 'back' | 'replaced' = 'new') =>
    fire({ tabId, type: 'navigated', url, status: 200, transition: 'link', entry })
  const title = (tabId: number, value: string) => fire({ tabId, type: 'title', title: value })
  const rowsOf = () => state().current!.rows.map((row) => `${'.'.repeat(row.depth)}${row.title}`)
  const activeTitle = () => {
    const current = state().current!
    return current.rows.find((row) => row.id === current.activeId)?.title
  }
  const idOf = (name: string) => state().current!.rows.find((row) => row.title === name)!.id
  /** Opens a page by typing it: the first one creates the tab, as navigation:go does. */
  const visit = (tabId: number, name: string) => {
    vi.advanceTimersByTime(1000)
    nav(tabId, `https://site.example/${name}`)
    title(tabId, name)
  }
  return {
    call,
    state,
    send,
    nav,
    title,
    visit,
    rowsOf,
    activeTitle,
    idOf,
    dir,
    fileMenu,
    press,
    focusUi,
    extra,
    extras,
    main,
  }
}

describe('stacks main', () => {
  beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }))
  afterEach(() => vi.useRealTimers())

  describe('folders of stacks', () => {
    /** Stacks `a`, `b` and `c` (tabs 1 to 3, `c` current and first in the order). */
    const three = () => {
      const app = setup()
      tabs.next = 4
      for (const [n, name] of ['a', 'b', 'c'].entries()) {
        tabs.open.add(n + 1)
        tabs.activate(n + 1)
        app.visit(n + 1, name)
      }
      const id = (name: string) => app.state().stacks.find((stack) => stack.name === name)!.id
      const create = (name: string, parentId: string | null = null) =>
        app.call(channels.createFolder, { name, parentId }) as string
      const put = (names: string[], folderId: string | null, folderIds: string[] = []) =>
        app.call(channels.moveToFolder, { stackIds: names.map(id), folderIds, folderId })
      /** `name: folder` of every stack in one. */
      const placed = () => {
        const { stacks, folders = [] } = app.state()
        return stacks
          .filter((stack) => stack.folderId)
          .map((stack) => `${stack.name}: ${folders.find((f) => f.id === stack.folderId)!.name}`)
      }
      const names = () => (app.state().folders ?? []).map((folder) => folder.name)
      return { ...app, id, create, put, placed, names }
    }

    it('hold stacks and folders, and are there after a restart', () => {
      const { call, create, put, placed, dir, state } = three()
      expect(state().folders).toBeUndefined()
      const climbing = create('  Climbing ')
      const peak = create('Howse Peak', climbing)
      put(['a', 'b'], peak)
      expect(placed()).toEqual(['b: Howse Peak', 'a: Howse Peak'])
      call(channels.setFolderView, true)
      call(channels.renameFolder, { folderId: peak, name: 'Howse' })
      quitListeners.forEach((quit) => quit())

      const again = setup(dir)
      expect(again.state().folderView).toBe(true)
      expect(again.state().folders).toEqual([
        { id: climbing, name: 'Climbing', parentId: null },
        { id: peak, name: 'Howse', parentId: climbing },
      ])
      expect(again.state().stacks.map((s) => s.folderId)).toEqual([undefined, peak, peak])
    })

    it('can’t be put into themselves; then nothing moves', () => {
      const { create, put, placed, state } = three()
      const outer = create('Outer')
      const inner = create('Inner', outer)
      expect(() => put(['a'], inner, [outer])).toThrow('into itself')
      expect(() => put(['a'], outer, [outer])).toThrow('into itself')
      expect(placed()).toEqual([])
      put([], null, [inner])
      expect(state().folders!.every((folder) => folder.parentId === null)).toBe(true)
    })

    it('check what they are given', () => {
      const { call, id, create } = three()
      const folderId = create('x')
      for (const [channel, value] of [
        [channels.createFolder, { name: 5, parentId: null }],
        [channels.createFolder, { name: 'x', parentId: 'nope' }],
        [channels.renameFolder, { folderId, name: 'x'.repeat(201) }],
        [channels.removeFolder, 'nope'],
        [channels.moveToFolder, { stackIds: [id('a')], folderIds: [], folderId: undefined }],
        [channels.moveToFolder, { stackIds: ['nope'], folderIds: [], folderId }],
        [channels.moveToFolder, { stackIds: 'nope', folderIds: [], folderId }],
        [channels.openFolder, undefined],
        [channels.setFolderView, 'yes'],
        [channels.create, 'nope'],
      ] as const) {
        expect(() => call(channel, value), channel).toThrow(TypeError)
      }
    })

    it('removed, leave what was in them where they were; nothing closes', () => {
      const { call, create, put, placed, names } = three()
      const outer = create('Outer')
      const middle = create('Middle', outer)
      create('Inner', middle)
      put(['a'], middle)
      call(channels.removeFolder, middle)
      expect(placed()).toEqual(['a: Outer'])
      expect(names()).toEqual(['Outer', 'Inner'])
      call(channels.removeFolder, outer)
      expect(placed()).toEqual([])
      expect(tabs.calls.filter((c) => c.startsWith('close'))).toEqual([])
    })

    it('get their closed stacks back, while they exist', () => {
      const { call, create, put, placed, id } = three()
      const folder = create('Climbing')
      put(['a', 'b'], folder)
      const [a, b] = [id('a'), id('b')]
      call(channels.close, a)
      call(channels.close, b)
      call(channels.restore, a)
      expect(placed()).toEqual(['a: Climbing'])
      call(channels.removeFolder, folder)
      call(channels.restore, b)
      expect(placed()).toEqual([])
    })

    it('take a new stack started in them', () => {
      const { call, create, state } = three()
      const folder = create('Climbing')
      call(channels.create, folder)
      expect(state().stacks[0]).toMatchObject({ name: '', folderId: folder })
    })

    it('without a stack go when the whole history is cleared', () => {
      const { create, put, names } = three()
      const outer = create('Outer')
      put(['a'], create('Emptied', outer))
      put(['c'], create('Kept', outer))
      clearedListener!(true)
      expect(names()).toEqual(['Outer', 'Kept'])
    })

    it('open side by side, the first in use; the current stack is taken along', () => {
      const { call, create, put, state, extras, id } = three()
      const folder = create('Climbing')
      put(['c', 'a'], folder)
      call(channels.openFolder, folder)
      expect(state().stacks.map((s) => [s.name, s.otherWindow])).toEqual([
        ['c', true],
        ['b', undefined],
        ['a', true],
      ])
      // The browser window goes on to the stack that isn't in the folder.
      expect(state().current!.name).toBe('b')
      const boxOf = (name: string) =>
        extras.find((own) => (own.call(channels.state) as StacksState).current!.name === name)!
          .window.setBounds.mock.lastCall![0]
      expect(boxOf('c')).toEqual({ x: 0, y: 0, width: 960, height: 1040 })
      expect(boxOf('a')).toEqual({ x: 960, y: 0, width: 960, height: 1040 })
      tabs.focused = []
      extras.forEach((own) => own.appear())
      expect(tabs.focused.at(-1)).toBe(3)

      // Again, with another stack: the windows there are move, only the new one opens.
      put(['b'], folder)
      call(channels.openFolder, folder)
      expect(extras).toHaveLength(3)
      expect(boxOf('c')).toEqual({ x: 0, y: 0, width: 640, height: 1040 })
      expect(boxOf('b')).toEqual({ x: 640, y: 0, width: 640, height: 1040 })
      expect(id('b')).toBeTruthy()
    })

    it('with folders inside, or nothing to show, don’t open in windows', () => {
      const { call, create, put, extras } = three()
      const outer = create('Outer')
      expect(() => call(channels.openFolder, outer)).toThrow('no pages')
      put(['a'], outer)
      create('Inner', outer)
      expect(() => call(channels.openFolder, outer)).toThrow('has folders inside')
      expect(extras).toEqual([])
    })

    it('are the assistant’s by path', () => {
      const { placed, names } = three()
      const folders = stackPort!.folders!
      expect(folders.group(['a', 'b'], 'climbing/Howse Peak')).toBe('climbing/Howse Peak')
      expect(folders.group(['c'], 'CLIMBING')).toBe('climbing')
      expect(folders.list()).toEqual([
        { path: 'climbing', stacks: 1, folders: 1 },
        { path: 'climbing/Howse Peak', stacks: 2, folders: 0 },
      ])
      expect(stackPort!.list().map((stack) => stack.folder)).toEqual([
        'climbing',
        'climbing/Howse Peak',
        'climbing/Howse Peak',
      ])
      expect(() => folders.group(['a', 'nope'], 'other')).toThrow('No tab is named @nope')
      expect(() => folders.move('climbing', 'Climbing/Howse Peak/x')).toThrow('into itself')
      expect(() => folders.remove('nope')).toThrow('no folder nope')
      expect(names()).toEqual(['climbing', 'Howse Peak'])

      expect(folders.move('climbing', 'Climbing')).toBe('Climbing')
      expect(folders.move('climbing/howse peak', 'Trips/2026')).toBe('Trips/2026')
      expect(folders.open('trips/2026')).toEqual({ opened: 2, stacks: 2 })
      folders.remove('Climbing')
      expect(folders.group(['a'], '')).toBe('')
      expect(placed()).toEqual(['b: 2026'])
    })
  })

  describe('a stack in a window of its own', () => {
    /** Stacks `a` (tab 1) and `b` (tab 2, current), each with a second page. */
    const two = () => {
      const app = setup()
      tabs.open.add(1).add(2)
      tabs.next = 3
      tabs.activate(1)
      app.visit(1, 'a')
      app.visit(1, 'a2')
      tabs.activate(2)
      app.visit(2, 'b')
      app.visit(2, 'b2')
      const id = (name: string) => app.state().stacks.find((stack) => stack.name === name)!.id
      const own = () => app.extra.call(channels.state) as StacksState
      return { ...app, id, own }
    }

    it('takes the current stack along with its tab and shows the next one instead', () => {
      const { call, state, id, own, extra } = two()
      call(channels.openWindow, id('b'))
      expect(state().current!.name).toBe('a')
      expect(state().stacks.map((s) => [s.name, s.otherWindow])).toEqual([
        ['b', true],
        ['a', undefined],
      ])
      expect(own().current).toMatchObject({ name: 'b', rows: [{ title: 'b' }, { title: 'b2' }] })
      expect(tabs.calls).toContain('window 2')
      expect(tabs.calls.filter((c) => /^(create|close|load)/.test(c))).toEqual([])
      expect(extra.load).toHaveBeenCalledOnce()
    })

    it('leaves the current stack alone when another one is opened, and loads one not opened yet', () => {
      const { dir, call, id } = two()
      call(channels.switch, id('b'))
      quitListeners.forEach((quit) => quit())
      const again = setup(dir)
      again.call(channels.openWindow, again.state().stacks.find((s) => s.name === 'a')!.id)
      expect(again.state().current!.name).toBe('b')
      expect(tabs.calls.slice(-2)).toEqual(['create 2 https://site.example/a2', 'window 2'])
    })

    it('names all stacks to the window, whose overview changes any of them', () => {
      const { call, id, extra, own, state } = two()
      call(channels.openWindow, id('b'))
      expect(own().stacks.map((s) => s.name)).toEqual(['b', 'a'])
      expect(own().current!.name).toBe('b')
      // Each window marks what the others show.
      const marked = (state: StacksState) =>
        state.stacks.filter((s) => s.otherWindow).map((s) => s.name)
      expect([marked(own()), marked(state())]).toEqual([['a'], ['b']])
      expect(own().recent).toEqual([id('b'), id('a')])
      for (const refused of [channels.history, channels.openSystemPage]) {
        expect(extra.channels()).not.toContain(refused)
      }
      expect(() => extra.call(channels.goToNode, 99)).toThrow(TypeError)
      const look = { color: 'red', icon: 'cup' }
      expect(extra.call(channels.rename, { stackId: id('b'), name: 'My B' })).toBe('my-b')
      extra.call(channels.setLook, { stackId: id('my-b'), ...look })
      expect(own().stacks[0]).toMatchObject({ name: 'my-b', ...look })
      extra.call(channels.setLook, { stackId: id('a'), ...look })
      expect(own().stacks[1]).toMatchObject({ name: 'a', ...look })
      extra.call(channels.goToNode, own().current!.rows[0]!.id)
      expect(tabs.calls.at(-1)).toBe('load 2 https://site.example/b')
      expect(() => call(channels.openWindow, 'nope')).toThrow(TypeError)
    })

    it('gives the stack back with its tab when the window is closed', () => {
      const { call, state, id, extra } = two()
      call(channels.openWindow, id('b'))
      extra.window.close()
      expect(tabs.calls.at(-1)).toBe('release')
      expect(tabs.open.has(2)).toBe(true)
      expect(state().current!.name).toBe('a')
      expect(state().stacks.some((s) => s.otherWindow)).toBe(false)
    })

    it('opens with a new tab for Ctrl/Cmd+N, which goes with it unless it was used', () => {
      const { press, state, extra, extras, nav, title } = setup(undefined, 'https://start.example/')
      nav(1, 'https://start.example/')
      vi.advanceTimersByTime(1000)
      expect(press('n')).toBe(true)
      expect(press('n', { isAutoRepeat: true })).toBe(true)
      expect(extras).toHaveLength(1)
      // The spare tab, waiting at the home page; the browser window stays as it was.
      expect(tabs.calls).toContain('window 2')
      expect(tabs.activeId).toBe(1)
      nav(2, 'https://start.example/')
      extra.appear()
      expect(tabs.focused.at(-1)).toBe(2)
      expect(state().stacks).toHaveLength(2)
      extra.window.close()
      expect(state().stacks).toHaveLength(1)
      expect(tabs.open.has(2)).toBe(false)

      stackPort!.openWindow!()
      const again = extras[1]!
      const tab = Number(
        tabs.calls
          .filter((call) => call.startsWith('window'))
          .at(-1)!
          .slice(7),
      )
      nav(tab, 'https://start.example/')
      nav(tab, 'https://site.example/a')
      title(tab, 'A')
      again.window.close()
      expect(state().stacks.map((s) => s.name)).toEqual(['a', ''])
    })

    it('starts at its prompt without a home page', () => {
      const { press, extra } = setup()
      press('n')
      extra.appear()
      expect(extra.ipc.send).toHaveBeenCalledWith('prompt:open', null)
    })

    it('shows the stack in the browser window again when asked, there or by the assistant', () => {
      for (const back of ['button', 'assistant']) {
        const { call, state, id, extra } = two()
        call(channels.openWindow, id('b'))
        if (back === 'button') extra.call(channels.toMainWindow)
        else stackPort!.switch('b')
        expect(extra.window.close).toHaveBeenCalledOnce()
        expect(state().current!.name).toBe('b')
        expect(tabs.activeId).toBe(2)
      }
    })

    /** `a` in the browser window, `b` in its own, `c` in none. */
    const three = () => {
      const app = two()
      tabs.open.add(3)
      tabs.next = 4
      tabs.activate(3)
      app.visit(3, 'c')
      app.call(channels.switch, app.id('a'))
      app.call(channels.openWindow, app.id('b'))
      return { ...app, port: portOf!(app.extra.window) }
    }

    it('gives the window’s assistant the stack shown there as the current one', () => {
      const { port, state, own, extra } = three()
      const current = (of: StackPort) => of.list().find((stack) => stack.current)!.name
      expect([current(stackPort!), current(port)]).toEqual(['a', 'b'])

      port.switch('c')
      expect(own().current!.name).toBe('c')
      expect(tabs.calls.at(-1)).toBe('window 3')
      expect([current(stackPort!), current(port)]).toEqual(['a', 'c'])
      expect(
        state()
          .stacks.filter((s) => s.otherWindow)
          .map((s) => s.name),
      ).toEqual(['c'])

      // From the browser window too, which goes on to another stack.
      port.switch('a')
      expect(own().current!.name).toBe('a')
      expect(state().current!.name).toBe('b')

      port.open()
      expect(own().current).toMatchObject({ name: '', rows: [] })
      expect(state().current!.name).toBe('b')
      expect(extra.window.close).not.toHaveBeenCalled()
    })

    it('goes to a stack typed in the window’s prompt there, or where it is shown', () => {
      const { id, state, own, extra, main } = three()
      extra.call(channels.switch, id('a'))
      expect(main.focus).toHaveBeenCalledOnce()
      expect(own().current!.name).toBe('b')
      extra.call(channels.switch, id('c'))
      expect(own().current!.name).toBe('c')
      expect(state().current!.name).toBe('a')
      const pages = extra.call(channels.pages) as StackPages[]
      const page = pages.find((s) => s.name === 'b')!.rows[0]!.id
      extra.call(channels.openPage, { stackId: id('b'), nodeId: page })
      expect(own().current!.name).toBe('b')
      expect(tabs.calls.at(-1)).toBe('load 2 https://site.example/b')
      expect(() => extra.call(channels.switch, 'nope')).toThrow(TypeError)
    })

    it('opens an address typed in the window’s prompt in a new stack there', () => {
      const { state, own, extra, nav } = three()
      const before = state().current!.name
      extra.call(channels.openAddress, 'https://typed.example/')
      const tab = tabs.next - 1
      expect(tabs.calls.slice(-2)).toEqual([
        `create ${tab} https://typed.example/`,
        `window ${tab}`,
      ])
      nav(tab, 'https://typed.example/')
      expect(own().current!.rows).toHaveLength(1)
      expect(own().current!.rows[0]!.url).toBe('https://typed.example/')
      // The stack shown there before is among the others again; the browser window stays as it was.
      expect(state().stacks.find((s) => s.name === 'b')!.otherWindow).toBeUndefined()
      expect(state().current!.name).toBe(before)
      expect(() => extra.call(channels.openAddress, 'file:///etc/passwd')).toThrow(TypeError)
    })

    it('leaves the System stack shown when another window’s assistant starts to work', () => {
      const { call, state, extra } = three()
      call(channels.openSystemPage, 'history')
      runStarted!(extra.window)
      expect(state().current!.id).toBe('system')
      startRun!()
      expect(state().current!.name).toBe('a')
    })

    it('raises the browser window for one of its own pages asked for in another window', () => {
      const { call, extra, main } = three()
      call(channels.openSystemPage, 'history')
      expect(main.focus).not.toHaveBeenCalled()
      extra.window.isFocused.mockReturnValue(true)
      call(channels.openSystemPage, 'skills')
      expect(main.focus).toHaveBeenCalledOnce()
    })

    it('brings the window to the front when the stack is chosen', () => {
      const { call, state, id, extra } = two()
      call(channels.openWindow, id('b'))
      call(channels.switch, id('b'))
      expect(extra.window.focus).toHaveBeenCalledTimes(1)
      const node = (call(channels.pages) as StackPages[]).find((s) => s.name === 'b')!.rows[0]!.id
      call(channels.openPage, { stackId: id('b'), nodeId: node })
      expect(extra.window.focus).toHaveBeenCalledTimes(2)
      expect(tabs.calls.at(-1)).toBe('load 2 https://site.example/b')
      expect(state().current!.name).toBe('a')
    })

    it('closes the window with its stack, and offers to undo that in the browser window', () => {
      const { call, state, id, nav, extra, own } = two()
      call(channels.openWindow, id('b'))
      extra.call(channels.goToNode, own().current!.rows[0]!.id)
      nav(2, 'https://site.example/b')
      extra.call(channels.closeBranch, own().current!.rows[0]!.id)
      expect(extra.window.close).toHaveBeenCalledOnce()
      expect(tabs.open.has(2)).toBe(false)
      expect(state().stacks.map((s) => s.name)).toEqual(['a'])
      call(channels.undoClose, state().closed!.id)
      expect(state().current!.name).toBe('b')
    })

    it('offers to undo a closed branch where it was closed', () => {
      const { call, state, id, nav, visit, extra, own } = two()
      visit(2, 'b3')
      call(channels.openWindow, id('b'))
      extra.call(channels.goToNode, own().current!.rows[1]!.id)
      nav(2, 'https://site.example/b2')
      extra.call(channels.closeBranch, own().current!.rows[1]!.id)
      expect(state().closed).toBeUndefined()
      extra.call(channels.undoClose, own().closed!.id)
      expect(own().current!.rows).toHaveLength(3)
    })

    it('opens a new stack in the browser window when the only one moves out', () => {
      const { call, state, id, visit } = setupOne()
      visit(1, 'a')
      call(channels.openWindow, id('a'))
      expect(state().current).toMatchObject({ name: '' })
      expect(tabs.activeId).not.toBe(1)
    })

    it('never shows it in the browser window when the current stack closes', () => {
      const { call, state, id } = two()
      call(channels.openWindow, id('b'))
      call(channels.close, id('a'))
      expect(state().current).toBeNull()
      expect(state().stacks.map((s) => s.name)).toEqual(['b'])
    })

    it('runs the shortcuts of a focused window there, a new stack and the overview too', () => {
      const { call, id, extra, fileMenu, send, main } = two()
      call(channels.openWindow, id('b'))
      extra.window.isFocused.mockReturnValue(true)
      const click = (item: string) =>
        (fileMenu.find((entry) => entry.id === item)!.click as () => void)()
      send.mockClear()
      click('stacks-reload')
      expect(extra.ipc.send).toHaveBeenCalledWith(channels.command, 'reload')
      expect(send).not.toHaveBeenCalledWith(channels.command, 'reload')
      click('stacks-new')
      click('stacks-overview')
      expect(extra.ipc.send).toHaveBeenCalledWith(channels.command, 'new')
      expect(extra.ipc.send).toHaveBeenCalledWith(channels.command, 'overview')
      expect(send).not.toHaveBeenCalledWith(channels.command, expect.anything())
      expect(main.focus).not.toHaveBeenCalled()
    })

    it('covers only its own page with its overview', async () => {
      const { call, id, extra } = two()
      call(channels.openWindow, id('b'))
      setHiddenIn.mockClear()
      await extra.call(channels.coverForOverview)
      extra.call(channels.overviewShown, true)
      expect(setHiddenIn).toHaveBeenLastCalledWith(true, 'stacks')
      expect(setHidden).not.toHaveBeenCalled()
      extra.call(channels.overviewShown, false)
      expect(setHiddenIn).toHaveBeenLastCalledWith(false, 'stacks')
    })

    it('opens a new tab there, in a folder if asked', () => {
      const { call, id, extra, own, state } = two()
      call(channels.openWindow, id('b'))
      const folder = extra.call(channels.createFolder, { name: 'F', parentId: null })
      extra.call(channels.create, folder)
      expect(own().current).toMatchObject({ name: '', rows: [] })
      expect(own().stacks[0]).toMatchObject({ folderId: folder })
      expect(state().current!.name).toBe('a')
      expect(extra.ipc.send).toHaveBeenCalledWith('prompt:open', null)
      // An empty one already is a new one.
      extra.call(channels.create)
      expect(own().stacks).toHaveLength(3)
    })

    it('shows a link’s new tab there, and goes back to the tab before when that closes', () => {
      const { call, id, extra, own, state, main, visit } = two()
      call(channels.openWindow, id('b'))
      tabs.open.add(9)
      fire({ tabId: 9, type: 'opened', openerId: 2, active: true })
      visit(9, 'linked')
      expect(own().current!.name).toBe('linked')
      expect(state().current!.name).toBe('a')
      expect(main.focus).not.toHaveBeenCalled()

      const root = own().current!.rows[0]!.id
      visit(9, 'child')
      extra.call(channels.closeBranch, root)
      expect(own().current!.name).toBe('b')
      expect(extra.window.close).not.toHaveBeenCalled()
      expect(state().closed).toBeUndefined()
      extra.call(channels.undoClose, own().closed!.id)
      expect(own().current!.name).toBe('linked')
      expect(state().current!.name).toBe('a')

      // A pop-up that closed itself gives way to its page.
      const tab = Number(
        tabs.calls
          .filter((c) => c.startsWith('window'))
          .at(-1)!
          .slice(7),
      )
      fire({ tabId: tab, type: 'closed', openerId: 2 })
      expect(own().current!.name).toBe('b')
      expect(extra.window.close).not.toHaveBeenCalled()
    })

    function setupOne() {
      const app = setup(undefined, 'https://home.example/')
      vi.advanceTimersByTime(0)
      const first = tabs.activeId!
      const id = (name: string) => app.state().stacks.find((stack) => stack.name === name)!.id
      const visit = (_: number, name: string) => {
        app.nav(first, 'https://home.example/')
        app.visit(first, name)
      }
      return { ...app, id, visit }
    }
  })

  describe('the System stack', () => {
    /** Two stacks, `b` current, and the history and skills pages opened over it. */
    const withPages = () => {
      const app = setup()
      tabs.open.add(1).add(2)
      tabs.next = 3
      tabs.activate(1)
      app.visit(1, 'a')
      tabs.activate(2)
      app.visit(2, 'b')
      vi.advanceTimersByTime(1000)
      app.call(channels.openSystemPage, 'history')
      vi.advanceTimersByTime(1000)
      app.call(channels.openSystemPage, 'skills')
      const names = () => app.state().stacks.map((stack) => stack.name)
      const id = (name: string) => app.state().stacks.find((stack) => stack.name === name)!.id
      const shown = () => (app.call(channels.system) as SystemState).shown
      return { ...app, names, id, shown }
    }

    it('lists the open pages in a stack on top, the last asked for active', () => {
      const { state, names, rowsOf, activeTitle, call, shown, idOf } = withPages()
      expect(names()).toEqual(['system', 'b', 'a'])
      expect(state().stacks[0]).toMatchObject({ system: true, pages: 2 })
      expect(rowsOf()).toEqual(['History', 'Skills'])
      expect(activeTitle()).toBe('Skills')
      call(channels.goToNode, idOf('History'))
      expect(shown()).toBe('history')
      // Asked for again: no second row.
      call(channels.openSystemPage, 'skills')
      expect(rowsOf()).toEqual(['History', 'Skills'])
    })

    it('shows the web page again for anything opened in another stack, and stays open', () => {
      const { call, id, shown, state, nav } = withPages()
      const ways: [string, () => void][] = [
        ['the tab behind it', () => call(channels.switch, id('b'))],
        ['another tab', () => call(channels.switch, id('a'))],
        ['a page of a tab', () => call(channels.openPage, { stackId: id('b'), nodeId: 1 })],
        ['a page asked for in the tab', () => fire({ tabId: tabs.activeId!, type: 'requested' })],
        ['a typed address', () => call(channels.openAddress, 'https://site.example/typed')],
        ['a run of the assistant', () => startRun!()],
        ['a new tab', () => call(channels.create)],
      ]
      for (const [way, go] of ways) {
        call(channels.openSystemPage, 'history')
        go()
        expect(shown(), way).toBeNull()
        expect(state().current!.name, way).not.toBe('system')
        expect(state().stacks[0]!.name, way).toBe('system')
      }
      // A page behind it that moves on by itself doesn't.
      call(channels.switch, 'system')
      nav(tabs.activeId!, 'https://site.example/refreshed')
      expect(shown()).toBe('history')
    })

    it('takes part in Ctrl+Tab by when it was used', () => {
      const { call, id, state } = withPages()
      expect(state().recent).toEqual(['system', id('b'), id('a')])
      vi.advanceTimersByTime(1000)
      call(channels.switch, id('b'))
      expect(state().recent).toEqual([id('b'), 'system', id('a')])
      vi.advanceTimersByTime(1000)
      call(channels.switch, id('a'))
      expect(state().recent).toEqual([id('a'), id('b'), 'system'])
    })

    it('closes pages one by one, then shows the web page with the keyboard', () => {
      const { call, shown, idOf, state, names } = withPages()
      call(channels.closeNode, idOf('Skills'))
      expect(shown()).toBe('history')
      tabs.focused = []
      call(channels.closeSystemPage, 'history')
      expect(state().current!.name).toBe('b')
      expect(names()).toEqual(['b', 'a'])
      expect(tabs.focused).toEqual([2])
      call(channels.openSystemPage, 'map')
      call(channels.openSystemPage, 'recall')
      call(channels.close, 'system')
      expect(names()).toEqual(['b', 'a'])
    })

    it('stays shown when a web stack is closed from the list', () => {
      const { call, id, shown, names } = withPages()
      call(channels.close, id('b'))
      expect(shown()).toBe('skills')
      expect(names()).toEqual(['system', 'a'])
      call(channels.close, id('a'))
      expect(shown()).toBe('skills')
    })

    it('is found with its pages in the prompt, but kept from the assistant and the disk', () => {
      const { call, dir } = withPages()
      const [own] = call(channels.pages) as StackPages[]
      expect(own!.rows.map((row) => `${row.ref} ${row.url}`)).toEqual([
        'history /history',
        'skills /skills',
      ])
      expect(call(channels.outline, 'system/skills')).toContain('Skills: /skills')
      expect(stackPort!.list().map((stack) => stack.name)).toEqual(['b', 'a'])
      expect(stackPort!.close('system')).toBe(false)
      quitListeners.forEach((quit) => quit())
      expect(readFileSync(join(dir, 'stacks.json'), 'utf8')).not.toContain('system')
    })

    it('gives the keyboard to the shown page only', () => {
      const { call, id } = withPages()
      const asked = () => (call(channels.system) as SystemState).asked
      const before = asked()
      expect(focusSystemPage()).toBe(true)
      expect(asked()).toBe(before + 1)
      call(channels.switch, id('b'))
      expect(focusSystemPage()).toBe(false)
    })

    it('checks its arguments and refuses what the System stack can’t do', () => {
      const { call } = withPages()
      const look = { color: 'red', icon: 'star' }
      for (const [channel, value] of [
        [channels.openSystemPage, 'settings'],
        [channels.closeSystemPage, null],
        [channels.goToNode, 999],
        [channels.closeNode, 3],
        [channels.closeBranch, 3],
        [channels.openPage, { stackId: 'system', nodeId: 'history' }],
        [channels.rename, { stackId: 'system', name: 'mine' }],
        [channels.setLook, { stackId: 'system', ...look }],
        [channels.move, { stackId: 'system', index: 1 }],
      ] as const) {
        expect(() => call(channel, value), channel).toThrow(TypeError)
      }
    })
  })

  it('builds the tree of the first tab, navigates to nodes and branches', () => {
    const { call, visit, rowsOf, activeTitle, idOf, state, nav } = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    visit(1, 'A')
    visit(1, 'B')
    visit(1, 'C')
    expect(rowsOf()).toEqual(['A', '.B', '..C'])
    expect(state().current!.name).toBe('a')

    call(channels.goToNode, idOf('A'))
    expect(tabs.calls.at(-1)).toBe('load 1 https://site.example/A')
    nav(1, 'https://site.example/A')
    expect(rowsOf()).toEqual(['A', '.B', '..C'])
    expect(activeTitle()).toBe('A')

    // Chromium still has B next to A: going to it uses the session history.
    tabs.history.set(1, {
      urls: ['https://site.example/A', 'https://site.example/B', 'https://site.example/C'],
      index: 0,
    })
    call(channels.goToNode, idOf('B'))
    expect(tabs.calls.at(-1)).toBe('goToIndex 1 1')
    nav(1, 'https://site.example/B')
    visit(1, 'C2')
    expect(rowsOf()).toEqual(['A', '.B', '..C', '..C2'])
    expect(activeTitle()).toBe('C2')
  })

  it('shows a page that is still loaded as it was, and ends those closed in the tree', () => {
    const { call, visit, rowsOf, idOf, activeTitle, nav } = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    visit(1, 'A')
    visit(1, 'B')
    visit(1, 'C')
    const [a, b, c] = [idOf('A'), idOf('B'), idOf('C')] as [number, number, number]
    expect(tabs.kept.get(1)).toEqual([a, b, c])
    tabs.loaded.add(b)
    call(channels.goToNode, b)
    expect(tabs.calls.at(-1)).toBe(`showKept 1 ${b}`)
    // One that isn't loads, also when it replaces a load that is told of as failed.
    const { load } = tabs
    tabs.load = (id, url) => {
      fire({ tabId: 1, type: 'failed' })
      return load(id, url)
    }
    call(channels.goToNode, a)
    expect(tabs.calls.at(-1)).toBe('load 1 https://site.example/A')
    nav(1, 'https://site.example/A')
    expect(rowsOf()).toEqual(['A', '.B', '..C'])
    expect(activeTitle()).toBe('A')
    call(channels.closeNode, c)
    expect(tabs.kept.get(1)).toEqual([b, a])
  })

  it('takes over back and forward with the tree', () => {
    const { visit, idOf, nav, call, activeTitle } = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    visit(1, 'A')
    visit(1, 'B')
    expect(resolver!.canGoBack(1)).toBe(true)
    expect(resolver!.canGoForward(1)).toBe(false)
    expect(resolver!.back(1)).toBe(true)
    expect(tabs.calls.at(-1)).toBe('load 1 https://site.example/A')
    nav(1, 'https://site.example/A')
    expect(activeTitle()).toBe('A')
    expect(resolver!.forward(1)).toBe(true)
    nav(1, 'https://site.example/B')
    expect(activeTitle()).toBe('B')
    expect(resolver!.back(99)).toBe(false)
    // A failed load forgets the target: the next navigation is a link again.
    call(channels.goToNode, idOf('A'))
    fire({ tabId: 1, type: 'failed' })
    visit(1, 'D')
    expect(activeTitle()).toBe('D')
  })

  it('starts a new stack for a new-tab link and switches between stacks', () => {
    const { call, visit, state, rowsOf } = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    visit(1, 'Home')
    fire({ tabId: 2, type: 'opened', openerId: 1, active: true })
    tabs.open.add(2)
    tabs.activate(2)
    visit(2, 'Docs')
    expect(state().stacks.map((s) => s.name)).toEqual(['docs', 'home'])
    expect(rowsOf()).toEqual(['Docs'])

    // A background tab gets a stack but stays in the background.
    fire({ tabId: 3, type: 'opened', openerId: 2, active: false })
    visit(3, 'Later')
    expect(state().current!.name).toBe('docs')

    const home = state().stacks.find((s) => s.name === 'home')!
    call(channels.switch, home.id)
    expect(tabs.activeId).toBe(1)
    // The shown page takes focus, so keys (Ctrl+Tab) keep reaching a webContents.
    expect(tabs.focused.at(-1)).toBe(1)
    expect(rowsOf()).toEqual(['Home'])
    // Switching makes it the most recent, but the order stays: new stacks on top.
    expect(state().recent[0]).toBe(home.id)
    expect(state().stacks.map((s) => s.name)).toEqual(['later', 'docs', 'home'])

    // Closing the current stack shows the most recently used one left.
    const next = state().recent.find((id) => id !== home.id)!
    const tabOf = { docs: 2, later: 3 } as Record<string, number>
    call(channels.close, home.id)
    expect(tabs.calls).toContain('close 1')
    expect(state().current!.id).toBe(next)
    expect(tabs.activeId).toBe(tabOf[state().current!.name])
    expect(tabs.focused.at(-1)).toBe(tabOf[state().current!.name])

    expect(() => call(channels.switch, 'nope')).toThrow(TypeError)
    expect(() => call(channels.close, 42)).toThrow(TypeError)
    expect(() => call(channels.goToNode, 999)).toThrow(TypeError)
    expect(() => call(channels.goToNode, '1')).toThrow(TypeError)
    expect(() => call(channels.outline, 1)).toThrow(TypeError)
  })

  it('goes back to the page that opened a pop-up when the pop-up closes itself', () => {
    const { call, visit, state } = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    visit(1, 'Site')
    const popUp = (tabId: number, title: string, active: boolean) => {
      fire({ tabId, type: 'opened', openerId: 1, active })
      tabs.open.add(tabId)
      if (active) tabs.activate(tabId)
      visit(tabId, title)
    }
    popUp(2, 'Other', true)
    call(channels.switch, state().stacks.find((s) => s.name === 'site')!.id)
    popUp(3, 'Sign-in', true)
    // The user looked at another tab meanwhile, so that one was used last.
    call(channels.switch, state().stacks.find((s) => s.name === 'other')!.id)
    call(channels.switch, state().stacks.find((s) => s.name === 'sign-in')!.id)
    fire({ tabId: 3, type: 'closed', openerId: 1 })
    expect(state().stacks.map((s) => s.name)).toEqual(['other', 'site'])
    expect(state().current!.name).toBe('site')
    expect(tabs.activeId).toBe(1)

    // One in the background closes without a change to what is shown.
    popUp(4, 'Later', false)
    fire({ tabId: 4, type: 'closed', openerId: 1 })
    expect(state().current!.name).toBe('site')
    expect(state().stacks).toHaveLength(2)
  })

  it('creates an empty stack, and the first tab without a stack adopts it', () => {
    const { call, visit, state, send } = setup()
    call(channels.create)
    expect(tabs.calls).toEqual(['create 1 active'])
    // An empty stack starts at the prompt.
    expect(send).toHaveBeenCalledWith('prompt:open', null)
    call(channels.create)
    expect(tabs.calls).toEqual(['create 1 active'])
    expect(state().current).toMatchObject({ name: '', rows: [] })
    visit(1, 'First')
    expect(state().stacks).toHaveLength(1)
    expect(state().current!.name).toBe('first')
  })

  it('lets the assistant open a new stack like Ctrl/Cmd+N', () => {
    setup()
    stackPort!.open()
    expect(tabs.calls).toEqual(['create 1 active'])
  })

  it('lists every stack with its pages for the assistant, most recently used first', () => {
    const { visit } = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    visit(1, 'Home')
    visit(1, 'Page')
    fire({ tabId: 2, type: 'opened', openerId: 1, active: true })
    tabs.open.add(2)
    tabs.activate(2)
    visit(2, 'Docs')
    expect(stackPort!.list()).toEqual([
      {
        name: 'docs',
        rootTitle: 'Docs',
        current: true,
        imported: false,
        pages: [
          { title: 'Docs', url: 'https://site.example/Docs', depth: 0, ref: 'docs', active: true },
        ],
      },
      {
        name: 'home',
        rootTitle: 'Home',
        current: false,
        imported: false,
        pages: [
          { title: 'Home', url: 'https://site.example/Home', depth: 0, ref: 'home', active: false },
          { title: 'Page', url: 'https://site.example/Page', depth: 1, ref: 'page', active: true },
        ],
      },
    ])
  })

  it('lets the assistant switch and close stacks by name', () => {
    const { visit, state } = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    visit(1, 'Home')
    fire({ tabId: 2, type: 'opened', openerId: 1, active: true })
    tabs.open.add(2)
    tabs.activate(2)
    visit(2, 'Docs')
    expect(state().current!.name).toBe('docs')

    expect(stackPort!.switch('nope')).toBe(false)
    expect(stackPort!.switch('home')).toBe(true)
    expect(state().current!.name).toBe('home')
    expect(tabs.activeId).toBe(1)
    expect(tabs.focused.at(-1)).toBe(1)

    // Closing the current stack makes the most recent other one current.
    expect(stackPort!.close('nope')).toBe(false)
    expect(stackPort!.close('home')).toBe(true)
    expect(state().stacks.map((stack) => stack.name)).toEqual(['docs'])
    expect(state().current!.name).toBe('docs')
    expect(tabs.activeId).toBe(2)
  })

  it('lets the assistant move a stack in the order, which is saved', () => {
    const dir = mkdtempSync(join(tmpdir(), 'antimony-stacks-'))
    writeFileSync(
      join(dir, 'stacks.json'),
      JSON.stringify({ version: 2, current: null, stacks: [], home: null }),
    )
    const { call, visit, state } = setup(dir)
    tabs.open.add(1)
    tabs.activeId = 1
    visit(1, 'One')
    for (const [tabId, title] of [
      [2, 'Two'],
      [3, 'Three'],
    ] as const) {
      fire({ tabId, type: 'opened', openerId: 1, active: false })
      visit(tabId, title)
    }
    const names = () => state().stacks.map((s) => s.name)
    expect(names()).toEqual(['three', 'two', 'one'])
    expect(stackPort!.move('nope', 1)).toBe(false)
    expect(stackPort!.move('one', 1)).toBe(true)
    expect(names()).toEqual(['one', 'three', 'two'])
    expect(stackPort!.move('one', 99)).toBe(true)
    expect(names()).toEqual(['three', 'two', 'one'])
    expect(stackPort!.list().map((s) => s.name)).toEqual(['three', 'two', 'one'])
    // The switcher's drag-and-drop moves by id and index.
    const two = state().stacks.find((s) => s.name === 'two')!
    call(channels.move, { stackId: two.id, index: 0 })
    expect(names()).toEqual(['two', 'three', 'one'])
    expect(() => call(channels.move, { stackId: 'nope', index: 0 })).toThrow(TypeError)
    expect(() => call(channels.move, { stackId: two.id, index: -1 })).toThrow(TypeError)
    expect(() => call(channels.move, { stackId: two.id, index: 1.5 })).toThrow(TypeError)
    expect(() => call(channels.move, null)).toThrow(TypeError)
    quitListeners.forEach((listener) => listener())
    const saved = JSON.parse(readFileSync(join(dir, 'stacks.json'), 'utf8')) as {
      version: number
      stacks: { name: string }[]
    }
    expect(saved.version).toBe(3)
    expect(saved.stacks.map((s) => s.name)).toEqual(['two', 'three', 'one'])
  })

  it('lets the assistant rename a stack: slugged, made unique, kept after more visits', () => {
    const { call, visit, state } = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    visit(1, 'Home')
    fire({ tabId: 2, type: 'opened', openerId: 1, active: true })
    tabs.open.add(2)
    tabs.activate(2)
    visit(2, 'Docs')
    const names = () => state().stacks.map((s) => s.name)

    expect(stackPort!.rename('nope', 'x')).toBeNull()
    expect(stackPort!.rename('docs', 'My Work Stuff!')).toEqual({
      name: 'my-work-stuff',
      asked: 'my-work-stuff',
    })
    expect(stackPort!.rename('home', 'my work stuff')).toEqual({
      name: 'my-work-stuff-2',
      asked: 'my-work-stuff',
    })
    // Nothing usable in the name, or the same name: nothing changes.
    expect(stackPort!.rename('my-work-stuff-2', '!!!')).toEqual({
      name: 'my-work-stuff-2',
      asked: '',
    })
    expect(stackPort!.rename('my-work-stuff', 'My work stuff')).toEqual({
      name: 'my-work-stuff',
      asked: 'my-work-stuff',
    })
    expect(stackPort!.rename('my-work-stuff', 'x'.repeat(40))!.name).toBe('x'.repeat(32))
    // The switcher renames by id and resolves with the name the stack got.
    const id = state().stacks.find((s) => s.name === 'my-work-stuff-2')!.id
    expect(call(channels.rename, { stackId: id, name: 'Home Again' })).toBe('home-again')
    expect(() => call(channels.rename, { stackId: 'nope', name: 'x' })).toThrow(TypeError)
    expect(() => call(channels.rename, { stackId: id, name: 3 })).toThrow(TypeError)
    expect(() => call(channels.rename, { stackId: id, name: 'x'.repeat(201) })).toThrow(TypeError)
    expect(stackPort!.rename('home-again', 'my-work-stuff-2')!.name).toBe('my-work-stuff-2')
    // Later visits don't rename it back.
    visit(2, 'Elsewhere')
    expect(names()).toEqual(['x'.repeat(32), 'my-work-stuff-2'])
  })

  it('lets the assistant close a page of any stack by its ref', () => {
    const { visit, state, rowsOf } = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    visit(1, 'Home')
    visit(1, 'Page')
    fire({ tabId: 2, type: 'opened', openerId: 1, active: true })
    tabs.open.add(2)
    tabs.activate(2)
    visit(2, 'Docs')

    expect(stackPort!.closePage('home', 'nope', false)).toBe(false)
    expect(stackPort!.closePage('nope', 'page', false)).toBe(false)
    // The active page of another (live) stack: its parent loads there; the current one stays.
    tabs.calls.length = 0
    expect(stackPort!.closePage('home', 'page', false)).toBe(true)
    expect(tabs.calls).toEqual(['load 1 https://site.example/Home'])
    expect(state().current!.name).toBe('docs')
    expect(
      stackPort!
        .list()
        .find((s) => s.name === 'home')!
        .pages.map((p) => p.ref),
    ).toEqual(['home'])
    // The last page closes the stack.
    expect(stackPort!.closePage('home', 'home', false)).toBe(true)
    expect(state().stacks.map((stack) => stack.name)).toEqual(['docs'])
    // The first page with the pages opened from it too, but not alone.
    visit(2, 'Manual')
    visit(2, 'Chapter')
    expect(stackPort!.closePage('docs', 'manual', false)).toBe(true)
    expect(rowsOf()).toEqual(['Docs', '.Chapter'])
    expect(stackPort!.closePage('docs', 'docs', true)).toBe(true)
    expect(state().stacks).toEqual([])
  })

  it('closes a page with its branch; the root closes the stack', () => {
    const { call, visit, rowsOf, activeTitle, idOf, state, nav } = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    visit(1, 'A')
    visit(1, 'B')
    visit(1, 'C')
    call(channels.goToNode, idOf('A'))
    nav(1, 'https://site.example/A')
    visit(1, 'D')
    expect(rowsOf()).toEqual(['A', '.B', '..C', '.D'])

    // Another branch: nothing loads.
    const calls = tabs.calls.length
    call(channels.closeBranch, idOf('B'))
    expect(rowsOf()).toEqual(['A', '.D'])
    expect(tabs.calls).toHaveLength(calls)

    // The active page: its parent loads.
    call(channels.closeBranch, idOf('D'))
    expect(rowsOf()).toEqual(['A'])
    expect(activeTitle()).toBe('A')
    expect(tabs.calls.at(-1)).toBe('load 1 https://site.example/A')

    expect(() => call(channels.closeBranch, 999)).toThrow(TypeError)
    expect(() => call(channels.closeBranch, 'A')).toThrow(TypeError)

    call(channels.closeBranch, idOf('A'))
    expect(tabs.calls.at(-1)).toBe('close 1')
    expect(state().stacks).toHaveLength(0)
  })

  it('closes only the page itself; the pages opened from it move up', () => {
    const { call, visit, rowsOf, activeTitle, idOf, state, nav } = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    for (const name of ['A', 'B', 'C']) visit(1, name)
    const { id, name } = state().current!

    // Above the page on screen: nothing loads, and there is nothing to undo.
    const calls = tabs.calls.length
    call(channels.closeNode, idOf('B'))
    expect(rowsOf()).toEqual(['A', '.C'])
    expect(activeTitle()).toBe('C')
    expect(tabs.calls).toHaveLength(calls)
    expect(state().closed).toBeUndefined()

    // The root on screen: the page opened from it takes its place, in the same stack.
    call(channels.goToNode, idOf('A'))
    nav(1, 'https://site.example/A')
    call(channels.closeNode, idOf('A'))
    expect(rowsOf()).toEqual(['C'])
    expect(activeTitle()).toBe('C')
    expect(tabs.calls.at(-1)).toBe('load 1 https://site.example/C')
    expect(state().current).toMatchObject({ id, name })

    expect(() => call(channels.closeNode, 999)).toThrow(TypeError)
    expect(() => call(channels.closeNode, 'C')).toThrow(TypeError)
    call(channels.closeNode, idOf('C'))
    expect(state().stacks).toHaveLength(0)
  })

  it('removes a stack with its last page and shows the one used before', () => {
    const { call, visit, rowsOf, idOf, state } = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    visit(1, 'Home')
    fire({ tabId: 2, type: 'opened', openerId: 1, active: true })
    tabs.open.add(2)
    tabs.activate(2)
    visit(2, 'A')
    visit(2, 'B')
    expect(state().current!.name).toBe('a')

    // The page on screen outlives the root it was opened from; closing it too empties the stack.
    call(channels.closeNode, idOf('A'))
    expect(rowsOf()).toEqual(['B'])
    expect(state().stacks).toHaveLength(2)
    call(channels.closeNode, idOf('B'))
    expect(state().stacks.map((stack) => stack.name)).toEqual(['home'])
    expect(state().current!.name).toBe('home')
    expect(rowsOf()).toEqual(['Home'])
    expect(tabs.activeId).toBe(1)
  })

  describe('undoing a close', () => {
    /** A → (B → C, D) with `active` shown. */
    const withBranch = (active = 'B') => {
      const app = setup()
      tabs.open.add(1)
      tabs.activeId = 1
      tabs.next = 2
      for (const name of ['A', 'B', 'C']) app.visit(1, name)
      app.call(channels.goToNode, app.idOf('A'))
      app.nav(1, 'https://site.example/A')
      app.visit(1, 'D')
      app.call(channels.goToNode, app.idOf(active))
      app.nav(1, `https://site.example/${active}`)
      return app
    }

    it('brings back a page with its branch, at the page shown before', () => {
      const { call, rowsOf, idOf, state, nav, activeTitle } = withBranch()
      call(channels.closeBranch, idOf('B'))
      nav(1, 'https://site.example/A')
      expect(rowsOf()).toEqual(['A', '.D'])
      const { closed } = state()
      expect(closed).toEqual({ id: closed!.id, title: 'B', children: 1 })
      expect(() => call(channels.undoClose, closed!.id + 1)).toThrow(TypeError)

      call(channels.undoClose, closed!.id)
      expect(rowsOf()).toEqual(['A', '.B', '..C', '.D'])
      expect(tabs.calls.at(-1)).toBe('load 1 https://site.example/B')
      nav(1, 'https://site.example/B')
      expect(activeTitle()).toBe('B')
      expect(state().closed).toBeUndefined()
      expect(() => call(channels.undoClose, closed!.id)).toThrow(TypeError)
    })

    it('stays on the page the user has gone to since', () => {
      const { call, rowsOf, idOf, state, nav, visit, activeTitle } = withBranch()
      call(channels.closeBranch, idOf('B'))
      nav(1, 'https://site.example/A')
      visit(1, 'E')
      const calls = tabs.calls.length
      call(channels.undoClose, state().closed!.id)
      expect(rowsOf()).toEqual(['A', '.B', '..C', '.D', '.E'])
      expect(activeTitle()).toBe('E')
      expect(tabs.calls).toHaveLength(calls)
    })

    it('brings back a stack closed with its root, in its place', () => {
      const { call, rowsOf, idOf, state, visit } = withBranch('A')
      const { id, name } = state().current!
      call(channels.create)
      visit(tabs.activeId!, 'Other')
      call(channels.switch, id)
      call(channels.closeBranch, idOf('A'))
      expect(rowsOf()).toEqual(['Other'])
      expect(state().closed).toMatchObject({ title: 'A', children: 3 })

      call(channels.undoClose, state().closed!.id)
      expect(rowsOf()).toEqual(['A', '.B', '..C', '.D'])
      expect(state().stacks.map((stack) => stack.name)).toEqual(['other', name])
      expect(tabs.calls.at(-1)).toMatch(/^create \d+ https:\/\/site\.example\/A active$/)
      expect(state().closed).toBeUndefined()
    })

    it('replaces the stack that opened because the last one was closed', () => {
      const { call, rowsOf, idOf, state } = withBranch('A')
      call(channels.setHome, 'https://home.example/')
      call(channels.closeBranch, idOf('A'))
      expect(state().stacks).toHaveLength(1)
      call(channels.undoClose, state().closed!.id)
      expect(rowsOf()).toEqual(['A', '.B', '..C', '.D'])
      expect(state().stacks).toHaveLength(1)
    })

    it('is offered only for the last close, of a page with children, while it is possible', () => {
      const { call, idOf, state } = withBranch()
      call(channels.closeBranch, idOf('B'))
      expect(state().closed).toBeDefined()
      call(channels.closeBranch, idOf('D'))
      expect(state().closed).toBeUndefined()
    })

    it('never brings back what was deleted from history', () => {
      for (const clear of [() => deletedListener!('any'), () => clearedListener!(false)]) {
        const { call, idOf, state } = withBranch()
        call(channels.closeBranch, idOf('B'))
        expect(state().closed).toBeDefined()
        clear()
        expect(state().closed).toBeUndefined()
      }
    })

    it('is not offered once the closed stack was restored or the parent page closed', () => {
      const { call, idOf, state } = withBranch('A')
      const { id } = state().current!
      call(channels.closeBranch, idOf('A'))
      call(channels.restore, id)
      expect(state().closed).toBeUndefined()

      call(channels.closeBranch, idOf('B'))
      expect(state().closed).toBeDefined()
      call(channels.close, id)
      expect(state().closed).toBeUndefined()
    })
  })

  it('opens new stacks at the home page, which persists', () => {
    const first = setup()
    expect(first.call(channels.home)).toBeNull()
    expect(() => first.call(channels.setHome, 'file:///etc/passwd')).toThrow(TypeError)
    expect(() => first.call(channels.setHome, 'not a url')).toThrow(TypeError)
    expect(() => first.call(channels.setHome, 42)).toThrow(TypeError)
    first.call(channels.setHome, 'https://start.example')
    expect(first.call(channels.home)).toBe('https://start.example/')

    first.call(channels.create)
    expect(tabs.calls).toEqual(['create 1 https://start.example/ active'])
    expect(tabs.focused).toEqual([1])
    first.visit(1, 'Start')
    // A second later a spare tab waits at the home page; the next new stack takes it.
    expect(tabs.calls.at(-1)).toBe('prepare 2 https://start.example/')
    first.call(channels.create)
    expect(tabs.activeId).toBe(2)
    expect(first.state().stacks).toHaveLength(2)
    quitListeners.forEach((listener) => listener())

    const again = setup(first.dir)
    expect(again.call(channels.home)).toBe('https://start.example/')
    again.call(channels.setHome, null)
    expect(again.call(channels.home)).toBeNull()
  })

  it('opens a typed address in a new stack and leaves the one shown as it was', () => {
    const { call, state, nav, title, visit, rowsOf } = setup()
    // The first address of all, with no stack yet.
    call(channels.openAddress, 'https://site.example/a')
    expect(tabs.calls).toEqual(['create 1 https://site.example/a active'])
    visit(1, 'a')
    call(channels.openAddress, 'https://site.example/b')
    expect(tabs.calls.at(-1)).toBe('create 2 https://site.example/b active')
    expect(tabs.focused.at(-1)).toBe(2)
    nav(2, 'https://site.example/b')
    title(2, 'b')
    expect(rowsOf()).toEqual(['b'])
    expect(state().stacks.map((stack) => stack.name)).toEqual(['b', 'a'])
    // The address of the page shown opens a stack of its own too.
    call(channels.openAddress, 'https://site.example/b')
    expect(tabs.calls.at(-1)).toBe('create 3 https://site.example/b active')
    for (const bad of ['file:///etc/passwd', 'not a url', 42]) {
      expect(() => call(channels.openAddress, bad)).toThrow(TypeError)
    }
  })

  it('opens a typed address in the stack shown while that has only the home page', () => {
    const { call, state, nav, title, rowsOf } = setup(undefined, 'https://start.example/')
    nav(1, 'https://start.example/')
    title(1, 'Start')
    call(channels.openAddress, 'https://site.example/a')
    expect(tabs.calls.at(-1)).toBe('load 1 https://site.example/a')
    expect(tabs.focused.at(-1)).toBe(1)
    nav(1, 'https://site.example/a')
    title(1, 'a')
    expect(rowsOf()).toEqual(['Start', '.a'])
    // Used now, so the next address gets a stack of its own.
    call(channels.openAddress, 'https://site.example/b')
    expect(tabs.calls.at(-1)).toMatch(/^create \d https:\/\/site\.example\/b active$/)
    expect(state().stacks).toHaveLength(2)
  })

  it('names a stack after the address typed before its home page arrived', () => {
    const { call, state, nav, title } = setup(undefined, 'https://start.example/')
    call(channels.openAddress, 'https://site.example/a')
    expect(tabs.calls).toEqual([
      'create 1 https://start.example/ active',
      'load 1 https://site.example/a',
    ])
    nav(1, 'https://site.example/a')
    title(1, 'a')
    expect(state().current!.name).toBe('a')
  })

  it('shows the pages as breadcrumbs or as a list, also after a restart', () => {
    const first = setup()
    expect(first.state()).not.toHaveProperty('breadcrumbs')
    expect(() => first.call(channels.setBreadcrumbs, 'yes')).toThrow(TypeError)
    first.call(channels.setBreadcrumbs, true)
    expect(first.state().breadcrumbs).toBe(true)
    quitListeners.forEach((listener) => listener())

    const again = setup(first.dir)
    expect(again.state().breadcrumbs).toBe(true)
    again.call(channels.setBreadcrumbs, false)
    expect(again.state()).not.toHaveProperty('breadcrumbs')
  })

  it('loads the home page in an empty current stack instead of opening another', () => {
    const { call } = setup()
    call(channels.create)
    call(channels.setHome, 'https://start.example/')
    call(channels.create)
    expect(tabs.calls).toEqual(['create 1 active', 'load 1 https://start.example/'])
  })

  it('keeps a spare tab at the home page and shows it, focused, for a new stack', () => {
    const { call, nav, title, state, rowsOf, dir } = setup(undefined, 'https://start.example/')
    expect(tabs.calls).toEqual(['create 1 https://start.example/ active'])
    vi.advanceTimersByTime(999)
    expect(tabs.calls).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(tabs.calls.at(-1)).toBe('prepare 2 https://start.example/')
    nav(1, 'https://site.example/A')
    title(1, 'A')
    // The spare isn't a stack until it's taken.
    expect(state().stacks).toHaveLength(1)
    quitListeners.forEach((listener) => listener())
    const stored = JSON.parse(readFileSync(join(dir, 'stacks.json'), 'utf8')) as {
      stacks: unknown[]
    }
    expect(stored.stacks).toHaveLength(1)

    call(channels.create)
    expect(tabs.activeId).toBe(2)
    expect(tabs.focused.at(-1)).toBe(2)
    expect(tabs.calls).toHaveLength(2)
    // Navigation reports the spare's held events once it's shown.
    nav(2, 'https://start.example/')
    title(2, 'Start')
    expect(rowsOf()).toEqual(['Start'])
    expect(state().current!.name).toBe('')
    expect(state().stacks).toHaveLength(2)

    // The next spare follows a second later and is replaced when 15 minutes old.
    vi.advanceTimersByTime(1000)
    expect(tabs.calls.at(-1)).toBe('prepare 3 https://start.example/')
    vi.advanceTimersByTime(15 * 60_000)
    expect(tabs.calls.slice(-2)).toEqual(['close 3', 'prepare 4 https://start.example/'])

    // A spare whose load failed isn't shown: the new stack loads the home page itself.
    tabs.preparedTabs.set(4, 'failed')
    call(channels.create)
    expect(tabs.calls.slice(-2)).toEqual(['close 4', 'create 5 https://start.example/ active'])
    expect(tabs.focused.at(-1)).toBe(5)
    nav(5, 'https://start.example/')

    // Nor is one older than 15 minutes whose timer didn't run (the computer slept).
    vi.advanceTimersByTime(1000)
    expect(tabs.calls.at(-1)).toBe('prepare 6 https://start.example/')
    vi.setSystemTime(Date.now() + 16 * 60_000)
    call(channels.create)
    expect(tabs.calls.slice(-2)).toEqual(['close 6', 'create 7 https://start.example/ active'])
  })

  it('replaces the spare when the home page changes and closes it when cleared', () => {
    const { call } = setup(undefined, 'https://start.example/')
    vi.advanceTimersByTime(1000)
    expect(tabs.calls.at(-1)).toBe('prepare 2 https://start.example/')
    call(channels.setHome, 'https://start.example/')
    vi.advanceTimersByTime(1000)
    expect(tabs.calls.at(-1)).toBe('prepare 2 https://start.example/')
    call(channels.setHome, 'https://other.example/')
    expect(tabs.calls.at(-1)).toBe('close 2')
    vi.advanceTimersByTime(1000)
    expect(tabs.calls.at(-1)).toBe('prepare 3 https://other.example/')
    call(channels.setHome, null)
    expect(tabs.calls.at(-1)).toBe('close 3')
    vi.advanceTimersByTime(60 * 60_000)
    expect(tabs.calls.at(-1)).toBe('close 3')
  })

  it('fills an empty current stack with the spare', () => {
    const { call, state } = setup()
    call(channels.create)
    call(channels.setHome, 'https://start.example/')
    vi.advanceTimersByTime(1000)
    call(channels.create)
    expect(tabs.calls).toEqual(['create 1 active', 'prepare 2 https://start.example/', 'close 1'])
    expect(tabs.activeId).toBe(2)
    expect(tabs.focused).toEqual([2])
    expect(state().stacks).toHaveLength(1)
  })

  it('opens a new stack at the default home page at start and after the last one closes', () => {
    const { call, nav, title, state, rowsOf } = setup(undefined, 'default')
    expect(call(channels.home)).toBe('https://www.bing.com/')
    expect(tabs.calls).toEqual(['create 1 https://www.bing.com/ active'])
    nav(1, 'https://www.bing.com/')
    title(1, 'Bing')
    fire({ tabId: 1, type: 'loaded', url: 'https://www.bing.com/' })
    expect(rowsOf()).toEqual(['Bing'])
    // Named after the first page reached from the home page, not the home page.
    expect(state().current!.name).toBe('')
    nav(1, 'https://site.example/Rust')
    title(1, 'Rust')
    expect(rowsOf()).toEqual(['Bing', '.Rust'])
    expect(state().current!.name).toBe('rust')
    expect(state().stacks[0]!.rootTitle).toBe('Rust')

    // A link-opened stack doesn't load the home page.
    tabs.open.add(tabs.next++)
    fire({ tabId: 2, type: 'opened', openerId: 1, active: false })
    expect(tabs.calls).toHaveLength(1)

    for (const stack of state().stacks) call(channels.close, stack.id)
    expect(tabs.calls.at(-1)).toBe('create 3 https://www.bing.com/ active')
    expect(state().stacks).toHaveLength(1)
  })

  it('opens new stacks at the default home page in profiles that saved none before version 2', () => {
    const dir = mkdtempSync(join(tmpdir(), 'antimony-stacks-'))
    writeFileSync(
      join(dir, 'stacks.json'),
      JSON.stringify({ current: null, stacks: [], home: null }),
    )
    const { call } = setup(dir)
    expect(call(channels.home)).toBe('https://www.bing.com/')
    expect(tabs.calls).toEqual(['create 1 https://www.bing.com/ active'])
    call(channels.setHome, null)
    quitListeners.forEach((listener) => listener())

    // Cleared after the upgrade, it stays cleared.
    expect(setup(dir).call(channels.home)).toBeNull()
  })

  it('opens nothing at start or after the last stack without a home page', () => {
    const { call, state } = setup()
    expect(tabs.calls).toEqual([])
    call(channels.create)
    call(channels.close, state().current!.id)
    expect(state().stacks).toEqual([])
    expect(tabs.calls).toEqual(['create 1 active', 'close 1'])
  })

  it('gives a tab the name of the page its search led to, unless the user named it', () => {
    const { dir, call, state, nav, title } = setup(undefined, 'https://www.bing.com/')
    nav(1, 'https://www.bing.com/')
    expect(state().current!.name).toBe('')
    nav(1, 'https://www.bing.com/search?q=netflix')
    expect(state().current!.name).toBe('netflix')
    nav(1, 'https://www.netflix.com/')
    title(1, 'Home - Netflix')
    expect(state().current!.name).toBe('home-netflix')

    call(channels.create)
    const tab = tabs.activeId!
    nav(tab, 'https://www.bing.com/')
    nav(tab, 'https://www.bing.com/search?q=films')
    call(channels.rename, { stackId: state().current!.id, name: 'films' })
    nav(tab, 'https://films.example/')
    title(tab, 'Film list')
    expect(state().current!.name).toBe('films')
    quitListeners.forEach((quit) => quit())

    // One from before is still called after the search engine.
    const file = join(dir, 'stacks.json')
    const stored = readFileSync(file, 'utf8')
    writeFileSync(file, stored.replace('"name": "home-netflix"', '"name": "bing-com-2"'))
    expect(readFileSync(file, 'utf8')).toContain('bing-com-2')
    expect(
      setup(dir)
        .state()
        .stacks.map((stack) => stack.name),
    ).toEqual(['films', 'home-netflix'])
  })

  it('sends Ctrl/Cmd+R, +T and +W to the UI and lists them in the File menu', () => {
    const { press, send, fileMenu } = setup()
    expect(fileMenu.map((item) => [item.label, item.accelerator])).toEqual([
      ['Reload Page', 'CmdOrCtrl+R'],
      ['New Tab', 'CmdOrCtrl+T'],
      ['New Window', 'CmdOrCtrl+N'],
      ['Close Page', 'CmdOrCtrl+W'],
      ['Close Page with Child Pages', 'CmdOrCtrl+Alt+W'],
      ['Focus Page List', 'CmdOrCtrl+E'],
      ['Search Page History', 'CmdOrCtrl+Shift+F'],
      ['Toggle Page List', 'CmdOrCtrl+B'],
      ['Open Tab in New Window', undefined],
      ['Previous Page', process.platform === 'darwin' ? 'Cmd+[' : 'Alt+Left'],
      ['Next Page', process.platform === 'darwin' ? 'Cmd+]' : 'Alt+Right'],
      ['All Tabs…', 'Ctrl+Tab'],
    ])
    expect(press('r')).toBe(true)
    expect(press('t')).toBe(true)
    expect(press('w')).toBe(true)
    expect(press('w', { alt: true, code: 'KeyW' })).toBe(true)
    expect(press('w', { alt: true, code: 'KeyW', isAutoRepeat: true })).toBe(true)
    expect(press('e')).toBe(true)
    expect(press('b')).toBe(true)
    // Held: swallowed, or the menu accelerator would toggle on each repeat.
    expect(press('b', { isAutoRepeat: true })).toBe(true)
    expect(press('b', { alt: true })).toBe(false)
    expect(send.mock.calls.filter(([channel]) => channel === channels.command)).toEqual([
      [channels.command, 'reload'],
      [channels.command, 'new'],
      [channels.command, 'close-page'],
      [channels.command, 'close-branch'],
      [channels.command, 'focus-tree'],
      [channels.command, 'toggle-panel'],
    ])
  })

  it('steps to the page beside with Alt+← and Alt+→ once per press, leaving the keyboard where it is', () => {
    const { press, send, focusUi, call } = setup()
    const mac = process.platform === 'darwin'
    const held = { control: false, meta: mac, alt: !mac }
    const [back, forward] = mac ? ['[', ']'] : ['ArrowLeft', 'ArrowRight']
    const sent = () =>
      send.mock.calls.filter(([channel]) => channel === channels.command).map(([, name]) => name)
    expect(press(back!, held)).toBe(true)
    expect(press(back!, { ...held, isAutoRepeat: true })).toBe(true)
    expect(press(forward!, held)).toBe(true)
    expect(sent()).toEqual(['page-back', 'page-forward'])
    expect(focusUi).not.toHaveBeenCalled()
    void call(channels.coverForOverview)
    call(channels.overviewShown, true)
    expect(press(back!, held)).toBe(true)
    expect(sent()).toHaveLength(2)
  })

  describe('the overview of all stacks', () => {
    const commandsOf = (send: ReturnType<typeof vi.fn>) =>
      send.mock.calls.filter(([channel]) => channel === channels.command).map(([, name]) => name)

    it('opens and steps with Ctrl+Tab, once per press, and nothing happens on release', () => {
      const { press, send, focusUi, fileMenu } = setup()
      const ctrl = { control: true, meta: false }
      expect(press('Tab', ctrl)).toBe(true)
      expect(press('Tab', { ...ctrl, isAutoRepeat: true })).toBe(true)
      expect(press('Tab', { ...ctrl, shift: true })).toBe(true)
      expect(press('Control', { type: 'keyUp', control: false, meta: false })).toBe(false)
      expect(commandsOf(send)).toEqual(['overview-next', 'overview-previous'])
      expect(focusUi).toHaveBeenCalled()

      // The menu only shows the keys: registered, they'd also run its click.
      const item = fileMenu.find((entry) => entry.label === 'All Tabs…')!
      expect(item.registerAccelerator).toBe(false)
      ;(item.click as () => void)()
      expect(commandsOf(send).slice(2)).toEqual(['overview'])
    })

    it('hides the page while it is open and closes for what must be seen', () => {
      const { press, send, call } = setup()
      expect(() => call(channels.overviewShown, 1)).toThrow(TypeError)
      void call(channels.coverForOverview)
      call(channels.overviewShown, true)
      expect(setHidden).toHaveBeenLastCalledWith(true, 'stacks')
      // The page can't be seen: it isn't closed or reloaded blindly.
      press('w')
      press('r')
      expect(commandsOf(send)).toEqual([])
      press('t')
      expect(setHidden).toHaveBeenLastCalledWith(false, 'stacks')
      expect(commandsOf(send)).toEqual(['overview-close', 'new'])
      void call(channels.coverForOverview)
      call(channels.overviewShown, true)
      call(channels.openSystemPage, 'history')
      expect(setHidden).toHaveBeenLastCalledWith(false, 'stacks')
    })

    it('gives a picture of the page to show through it, the page staying until it is drawn', async () => {
      const { call, press } = setup()
      const image = (width: number) => ({
        getSize: () => ({ width, height: 10 }),
        resize: ({ width }: { width: number }) => image(width),
        toJPEG: () => Buffer.from(`${width} wide`),
      })
      const url = (text: string) => `data:image/jpeg;base64,${Buffer.from(text).toString('base64')}`
      pageContents = { capturePage: async () => image(2560) }
      expect(await call(channels.coverForOverview)).toBe(url('1280 wide'))
      expect(setHidden).not.toHaveBeenCalled()

      // Something else was asked for before the UI had drawn it: the page isn't hidden any more.
      press('t')
      call(channels.overviewShown, true)
      expect(setHidden).not.toHaveBeenCalledWith(true, 'stacks')

      vi.spyOn(console, 'warn').mockImplementationOnce(() => {})
      pageContents = { capturePage: () => Promise.reject(new Error('gone')) }
      expect(await call(channels.coverForOverview)).toBeNull()
      // A page that doesn't paint doesn't keep the overview from opening.
      vi.useFakeTimers()
      pageContents = { capturePage: () => new Promise(() => {}) }
      const late = call(channels.coverForOverview)
      await vi.advanceTimersByTimeAsync(300)
      expect(await late).toBeNull()
      vi.useRealTimers()
      // One of the browser's own pages is no view: it shows through by itself.
      pageContents = { capturePage: async () => image(100) }
      call(channels.openSystemPage, 'history')
      expect(await call(channels.coverForOverview)).toBeNull()
    })

    it('sends the new order before Ctrl+Tab when a stack was just switched to', () => {
      const { press, send, call, visit, state } = setup()
      tabs.open.add(1).add(2)
      tabs.activate(1)
      visit(1, 'a')
      tabs.activate(2)
      visit(2, 'b')
      const other = state().recent[1]!
      const later = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000)
      call(channels.switch, other)
      later.mockRestore()
      send.mockClear()
      press('Tab', { control: true, meta: false })
      const sent = send.mock.calls.filter(([channel]) =>
        [channels.stateChanged, channels.command].includes(channel as never),
      )
      expect(sent.map(([channel]) => channel)).toEqual([channels.stateChanged, channels.command])
      expect((sent[0]![1] as StacksState).recent[0]).toBe(other)
    })

    it('keeps the keyboard when a stack is closed in it', () => {
      const { call, visit, state, focusUi } = setup()
      tabs.open.add(1).add(2)
      tabs.activate(1)
      visit(1, 'a')
      tabs.activate(2)
      visit(2, 'b')
      void call(channels.coverForOverview)
      call(channels.overviewShown, true)
      focusUi.mockClear()
      call(channels.close, state().stacks[0]!.id)
      expect(focusUi).toHaveBeenCalled()
    })

    it('serves every stack’s pages with what they are about', () => {
      const { call, visit } = setup()
      tabs.open.add(1)
      tabs.activate(1)
      visit(1, 'a')
      call(channels.openSystemPage, 'history')
      const index = call(channels.searchIndex) as IndexedStack[]
      expect(index.map((stack) => stack.pages.map((page) => [page.title, page.topics]))).toEqual([
        [['History', '']],
        [['a', 'about https://site.example/a']],
      ])
    })
  })

  it('serves outlines by name and publishes changes once per burst', async () => {
    const { call, visit, send, title } = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    visit(1, 'Home')
    visit(1, 'Page')
    expect(call(channels.outline, '@home')).toContain(
      '- Page — https://site.example/Page ← current',
    )
    expect(call(channels.outline, 'unknown')).toBeNull()
    await vi.advanceTimersByTimeAsync(20)
    send.mockClear()
    title(1, 'Page 2')
    title(1, 'Page 3')
    expect(send).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(20)
    expect(send.mock.calls.map(([channel]) => channel)).toEqual([
      channels.stateChanged,
      channels.soundChanged,
    ])
  })

  it('lists every stack’s pages with refs and opens a page of another stack', () => {
    const { call, visit, state } = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    visit(1, 'Home')
    visit(1, 'Page')
    fire({ tabId: 2, type: 'opened', openerId: 1, active: true })
    tabs.open.add(2)
    tabs.activate(2)
    visit(2, 'Docs')
    const pages = call(channels.pages) as StackPages[]
    expect(pages.map((stack) => [stack.name, stack.rows.map((row) => row.ref)])).toEqual([
      ['docs', ['docs']],
      ['home', ['home', 'page']],
    ])
    const home = pages[1]!
    expect(home.activeId).toBe(home.rows[1]!.id)
    expect(call(channels.outline, '@home/page')).toBe(
      'Page @home/page in tab @home (the tab’s current page):\nPage — https://site.example/Page',
    )
    expect(call(channels.outline, 'home/nope')).toBeNull()

    // Another stack's page: switch, then load it from the tree.
    tabs.history.set(1, {
      urls: ['https://site.example/Home', 'https://site.example/Page'],
      index: 1,
    })
    tabs.calls.length = 0
    call(channels.openPage, { stackId: home.id, nodeId: home.rows[0]!.id })
    expect(tabs.activeId).toBe(1)
    expect(tabs.calls).toEqual(['goToIndex 1 0'])
    expect(tabs.focused.at(-1)).toBe(1)
    expect(state().current!.name).toBe('home')

    // The page already shown isn't reloaded.
    const docs = pages[0]!
    call(channels.switch, docs.id)
    tabs.calls.length = 0
    call(channels.openPage, { stackId: docs.id, nodeId: docs.rows[0]!.id })
    expect(tabs.calls).toEqual([])
    expect(tabs.focused.at(-1)).toBe(2)

    expect(() => call(channels.openPage, { stackId: 'nope', nodeId: 1 })).toThrow(TypeError)
    expect(() => call(channels.openPage, { stackId: docs.id, nodeId: 999 })).toThrow(TypeError)
    expect(() => call(channels.openPage, { stackId: docs.id, nodeId: '1' })).toThrow(TypeError)
    expect(() => call(channels.openPage, null)).toThrow(TypeError)
  })

  it('shows which stacks play sound and mutes a stack without switching', async () => {
    const { call, visit, state, send } = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    visit(1, 'Video')
    fire({ tabId: 2, type: 'opened', openerId: 1, active: false })
    tabs.open.add(2)
    visit(2, 'Music')
    const audioOf = () => Object.fromEntries(state().stacks.map((s) => [s.name, s.audio]))
    expect(audioOf()).toEqual({ video: null, music: null })

    await vi.advanceTimersByTimeAsync(5000)
    send.mockClear()
    const written = readFileSync(join(userData, 'stacks.json'), 'utf8')
    tabs.sound.set(2, { audible: true, muted: false })
    fire({ tabId: 2, type: 'audio', audible: true, muted: false })
    await vi.advanceTimersByTimeAsync(20)
    expect(send).toHaveBeenCalledWith(channels.stateChanged, expect.anything())
    expect(audioOf()).toEqual({ video: null, music: 'playing' })
    tabs.sound.set(2, { audible: true, muted: true })
    expect(audioOf()).toEqual({ video: null, music: 'muted' })
    // A muted tab that went quiet keeps its indicator, so it can be unmuted.
    tabs.sound.set(2, { audible: false, muted: true })
    expect(audioOf()).toEqual({ video: null, music: 'muted' })
    // Sound isn't stored.
    vi.advanceTimersByTime(5000)
    expect(readFileSync(join(userData, 'stacks.json'), 'utf8')).toBe(written)

    const music = state().stacks.find((s) => s.name === 'music')!
    call(channels.setMuted, { stackId: music.id, muted: false })
    expect(tabs.calls.at(-1)).toBe('setMuted 2 false')
    expect(state().current!.name).toBe('video')
    expect(tabs.activeId).toBe(1)

    for (const bad of [
      undefined,
      music.id,
      { stackId: music.id },
      { stackId: music.id, muted: 'yes' },
      { stackId: 'nope', muted: true },
    ]) {
      expect(() => call(channels.setMuted, bad)).toThrow(TypeError)
    }
  })

  it('mutes all loaded pages from any window and tells every window their sound', async () => {
    const { call, visit, state, send, extra } = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    visit(1, 'Video')
    fire({ tabId: 2, type: 'opened', openerId: 1, active: false })
    tabs.open.add(2)
    visit(2, 'Music')
    const [video, music] = ['video', 'music'].map((name) =>
      state().stacks.find((stack) => stack.name === name),
    )
    call(channels.openWindow, music!.id)
    await vi.advanceTimersByTimeAsync(20)
    send.mockClear()
    extra.ipc.send.mockClear()

    tabs.sound.set(2, { audible: true, muted: false })
    fire({ tabId: 2, type: 'audio', audible: true, muted: false })
    await vi.advanceTimersByTimeAsync(20)
    const sounds = expect.arrayContaining([
      { stackId: video!.id, name: 'video', title: 'Video', audible: false, muted: false },
      { stackId: music!.id, name: 'music', title: 'Music', audible: true, muted: false },
    ])
    expect(send).toHaveBeenCalledWith(channels.soundChanged, sounds)
    expect(extra.ipc.send).toHaveBeenCalledWith(channels.soundChanged, sounds)
    expect(extra.call(channels.sound)).toEqual(sounds)

    // A page left behind in the tab is heard: the list names it.
    visit(2, 'Lyrics')
    tabs.sound.set(2, { audible: true, muted: false, kept: 1 })
    expect(extra.call(channels.sound)).toContainEqual(
      expect.objectContaining({ stackId: music!.id, title: 'Music', audible: true }),
    )

    tabs.calls.length = 0
    extra.call(channels.muteAll, true)
    expect(tabs.calls.sort()).toEqual(['setMuted 1 true', 'setMuted 2 true'])
    extra.call(channels.setMuted, { stackId: video!.id, muted: false })
    expect(tabs.calls.at(-1)).toBe('setMuted 1 false')
    expect(() => call(channels.muteAll, 'yes')).toThrow(TypeError)

    // The assistant's tool.
    expect(stackPort!.mute(null, true)).toBe(2)
    expect(stackPort!.mute('music', false)).toBe(1)
    expect(tabs.calls.at(-1)).toBe('setMuted 2 false')
    expect(stackPort!.mute('nope', true)).toBeNull()
    expect(stackPort!.list().find((stack) => stack.name === 'music')!.audio).toBe('playing')
  })

  it('persists stacks and restores only the current one in a tab', () => {
    const first = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    first.visit(1, 'One')
    first.visit(1, 'Two')
    fire({ tabId: 2, type: 'opened', openerId: 1, active: true })
    first.visit(2, 'Other')
    quitListeners.forEach((listener) => listener())
    const saved = JSON.parse(readFileSync(join(first.dir, 'stacks.json'), 'utf8'))
    expect(saved.stacks).toHaveLength(2)

    const again = setup(first.dir)
    expect(tabs.calls).toEqual(['create 1 https://site.example/Other active'])
    again.nav(1, 'https://site.example/Other')
    expect(again.rowsOf()).toEqual(['Other'])
    const one = again.state().stacks.find((s) => s.name === 'one')!
    again.call(channels.switch, one.id)
    expect(tabs.calls.at(-1)).toBe('create 2 https://site.example/Two active')
    again.nav(2, 'https://site.example/Two')
    expect(again.rowsOf()).toEqual(['One', '.Two'])
  })

  describe('the result of a script', () => {
    const guest = (title: string) =>
      ({ title, reload: () => {}, view: { webContents: { on: () => {} } } }) as never
    const withResult = () => {
      const app = setup()
      Object.assign(app.main.webContents, { isFocused: () => false })
      tabs.next = 2
      tabs.open.add(1)
      tabs.activeId = 1
      app.visit(1, 'One')
      return { ...app, id: getScriptTabs()!.show(guest('Pages of the week')) }
    }

    it('has a tab named after it, with one row that closes the tab', () => {
      const { state, call, id } = withResult()
      expect(state().current).toMatchObject({ id, name: 'pages-of-the-week', activeId: 1 })
      expect(state().current!.rows).toMatchObject([{ id: 1, title: 'Pages of the week' }])
      expect(state().stacks.find((stack) => stack.id === id)).toMatchObject({
        script: true,
        pages: 0,
      })
      expect(stackPort!.list().find((stack) => stack.script)).toMatchObject({ pages: [] })
      expect(() => call(channels.openWindow, id)).toThrow('no page')
      call(channels.closeNode, 1)
      expect(state().stacks.map((stack) => stack.name)).toEqual(['one'])
      expect(state().current!.name).toBe('one')
    })

    it('gives way to its next run in the same tab', () => {
      const { state, id } = withResult()
      expect(getScriptTabs()!.show(guest('Pages of the week'), id)).toBe(id)
      expect(state().stacks).toHaveLength(2)
      expect(tabs.calls.slice(-2)).toEqual(['guest 3 Pages of the week', 'close 2'])
      expect(tabs.activeId).toBe(3)
    })

    it('is neither stored, nor in the tab history, nor kept when history is cleared', () => {
      const { state, dir, call, id } = withResult()
      quitListeners.forEach((listener) => listener())
      const saved = JSON.parse(readFileSync(join(dir, 'stacks.json'), 'utf8'))
      expect(saved.stacks.map((stack: { name: string }) => stack.name)).toEqual(['one'])
      expect(saved.current).toBe(saved.stacks[0].id)

      const again = setup(dir)
      Object.assign(again.main.webContents, { isFocused: () => false })
      const added = getScriptTabs()!.show(guest('Graph'))
      expect((again.call(channels.history, '') as RecordedStack[]).map((s) => s.name)).toEqual([
        'one',
      ])
      clearedListener!(true)
      expect(again.state().stacks.some((stack) => stack.id === added)).toBe(false)
      expect([state, call, id]).toBeDefined()
    })

    it('of a macro has its tab back after a restart, and is made again only when that is chosen', () => {
      const { state, dir, id } = withResult()
      const saved = { name: 'graph', params: { days: '7' } }
      getScriptTabs()!.setSaved(id, saved)
      quitListeners.forEach((listener) => listener())

      const wake = vi.fn()
      provideScriptWaker(wake)
      tabs.open.clear()
      const again = setup(dir)
      Object.assign(again.main.webContents, { isFocused: () => false })
      expect(again.state().current!.name).toBe('one')
      expect(again.state().stacks.map((stack) => stack.id)).toContain(id)
      expect(wake).not.toHaveBeenCalled()
      again.call(channels.switch, id)
      expect(wake).toHaveBeenCalledWith(id, 'Pages of the week', saved)
      // The page stays until there is a result.
      expect(again.state().current!.name).toBe('one')
      // Closing the page doesn't start it either.
      again.call(channels.close, again.state().current!.id)
      expect(wake).toHaveBeenCalledOnce()
      expect(getScriptTabs()!.show(guest('Pages of the week'), id, saved)).toBe(id)
      expect(again.state().current!.id).toBe(id)
      expect(state).toBeDefined()
      provideScriptWaker(() => {})
    })

    it('stays when an address is opened over it, in a tab of its own', () => {
      const { state, id, visit } = withResult()
      tabs.open.add(9)
      tabs.activate(9)
      visit(9, 'Next')
      expect(state().current!.name).toBe('next')
      expect(state().stacks.some((stack) => stack.id === id)).toBe(true)
    })
  })

  it('shows the icon of the root page, or its letter, and keeps it after a restart', () => {
    const image = 'data:image/png;base64,abc'
    const first = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    first.visit(1, 'One')
    expect(first.state().stacks[0]).toMatchObject({ letter: 'S' })
    expect(first.state().stacks[0]).not.toHaveProperty('siteIcon')
    fire({ tabId: 1, type: 'icon', image })
    expect(first.state().stacks[0]).toMatchObject({ siteIcon: image })
    first.nav(1, 'https://other.example/')
    fire({ tabId: 1, type: 'icon', image: 'data:image/png;base64,other' })
    expect(first.state().stacks[0]).toMatchObject({ siteIcon: image })
    fire({ tabId: 99, type: 'icon', image })
    quitListeners.forEach((listener) => listener())
    expect(setup(first.dir).state().stacks[0]).toMatchObject({ siteIcon: image })
  })

  it('gives stacks a colour, changes it and the icon and keeps them after a restart', () => {
    const first = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    first.visit(1, 'One')
    fire({ tabId: 2, type: 'opened', openerId: 1, active: true })
    first.visit(2, 'Two')
    const look = (run: typeof first, name: string) => {
      const { color, icon } = run.state().stacks.find((s) => s.name === name)!
      return { color, icon }
    }
    expect(look(first, 'one')).not.toEqual(look(first, 'two'))
    const id = first.state().stacks.find((s) => s.name === 'one')!.id
    first.call(channels.setLook, { stackId: id, color: 'pink', icon: 'cart' })
    for (const bad of [
      { stackId: id, color: '#ff0000', icon: 'cart' },
      { stackId: id, color: 'pink', icon: 'nope' },
      { stackId: 'nope', color: 'pink', icon: 'cart' },
      null,
    ]) {
      expect(() => first.call(channels.setLook, bad)).toThrow(TypeError)
    }
    const two = look(first, 'two')
    expect(two.icon).toBeUndefined()
    quitListeners.forEach((listener) => listener())

    const again = setup(first.dir)
    expect(look(again, 'one')).toEqual({ color: 'pink', icon: 'cart' })
    expect(look(again, 'two')).toEqual(two)
    again.call(channels.setLook, { stackId: id, color: 'pink', icon: null })
    expect(look(again, 'one')).toEqual({ color: 'pink', icon: undefined })
  })

  it('moves a corrupt stacks.json aside', () => {
    const dir = mkdtempSync(join(tmpdir(), 'antimony-stacks-'))
    writeFileSync(join(dir, 'stacks.json'), JSON.stringify({ stacks: [{ id: 'x' }] }))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { state } = setup(dir)
    // The fallback has no stacks and the default home page, so one opens there.
    expect(tabs.calls).toEqual(['create 1 https://www.bing.com/ active'])
    expect(state().stacks).toHaveLength(1)
  })

  it('clears stacks with all of the browsing history', () => {
    const { visit, state, rowsOf } = setup()
    tabs.open.add(1)
    tabs.activeId = 1
    visit(1, 'One')
    visit(1, 'Two')
    fire({ tabId: 2, type: 'opened', openerId: 1, active: false })
    visit(2, 'Other')
    clearedListener!(false)
    expect(state().stacks).toHaveLength(2)
    clearedListener!(true)
    expect(state().stacks).toHaveLength(1)
    expect(rowsOf()).toEqual(['Two'])
    expect(tabs.calls).toContain('close 2')
  })

  describe('stack history', () => {
    type Listed = RecordedStack[]
    const start = (dir?: string) => {
      const stacks = setup(dir)
      const list = () => stacks.call(channels.history, '') as Listed
      const pages = (id: string) =>
        (stacks.call(channels.historyPages, id) as RecordedPage[]).map((page) => page.title)
      return { ...stacks, list, pages }
    }
    const firstTab = () => {
      tabs.open.add(1)
      tabs.activeId = 1
    }
    const quit = () => quitListeners.forEach((listener) => listener())

    it('restores a closed stack with every page ever open in it, after a restart too', () => {
      const first = start()
      firstTab()
      for (const name of ['A', 'B', 'C']) first.visit(1, name)
      const id = first.state().current!.id
      first.call(channels.setLook, { stackId: id, color: 'pink', icon: 'bell' })
      first.call(channels.goToNode, first.idOf('A'))
      first.nav(1, 'https://site.example/A', 'back')
      first.call(channels.closeNode, first.idOf('C'))
      first.call(channels.close, id)
      expect(first.state().stacks).toEqual([])
      expect(first.list()).toMatchObject([{ id, name: 'a', pages: 3 }])
      quit()

      const { call, state, rowsOf, activeTitle, list, pages } = start(first.dir)
      expect(state().stacks).toEqual([])
      expect(pages(id)).toEqual(['A', 'B', 'C'])
      call(channels.restore, id)
      expect(rowsOf()).toEqual(['A', '.B', '..C'])
      expect(activeTitle()).toBe('A')
      expect(tabs.calls).toContain('create 1 https://site.example/A active')
      expect(list()).toMatchObject([{ id, closedAt: null }])
      expect(state().stacks[0]).toMatchObject({ color: 'pink', icon: 'bell' })
      // Restoring an open stack only switches to it.
      call(channels.restore, id)
      expect(state().stacks).toHaveLength(1)
    })

    it('restores a stack at one of its pages, named apart from an open stack', () => {
      const { call, state, visit, activeTitle, idOf } = start()
      firstTab()
      visit(1, 'A')
      visit(1, 'B')
      const id = state().current!.id
      const pageId = idOf('A')
      call(channels.close, id)
      call(channels.create)
      visit(tabs.activeId!, 'A')
      call(channels.restorePage, { stackId: id, pageId })
      expect(activeTitle()).toBe('A')
      expect(state().current!.name).toBe('a-2')
      expect(state().stacks[0]!.id).toBe(id)
    })

    it('restores a stack whose first page was closed, all of its pages included', () => {
      const { call, visit, idOf, state, rowsOf, activeTitle } = setup()
      tabs.open.add(1)
      tabs.activeId = 1
      tabs.next = 2
      for (const name of ['A', 'B', 'C']) visit(1, name)
      const { id } = state().current!
      call(channels.closeNode, idOf('A'))
      expect(rowsOf()).toEqual(['B', '.C'])
      call(channels.closeNode, idOf('B'))
      expect(rowsOf()).toEqual(['C'])
      call(channels.restorePage, { stackId: id, pageId: 1 })
      expect(rowsOf()).toEqual(['C', '.A'])
      call(channels.close, id)
      call(channels.restore, id)
      expect(rowsOf()).toEqual(['C', '.A', '.B'])
      expect(activeTitle()).toBe('C')
    })

    it('opens a visited page in its stack: switched to, page reopened, or restored', () => {
      const { call, state, visit, rowsOf, activeTitle, idOf, nav } = start()
      const openVisited = (name: string) =>
        call(channels.openVisited, `https://site.example/${name}`)
      firstTab()
      tabs.next = 2
      for (const name of ['A', 'B', 'C']) visit(1, name)
      const first = state().current!.id
      call(channels.closeNode, idOf('C'))
      nav(1, 'https://site.example/B', 'back')
      call(channels.create)
      visit(tabs.activeId!, 'Z')
      const second = state().current!.id

      expect(openVisited('A')).toBe(true)
      expect(state().current!.id).toBe(first)
      nav(1, 'https://site.example/A')
      expect(activeTitle()).toBe('A')

      call(channels.switch, second)
      expect(openVisited('C')).toBe(true)
      expect(state().current!.id).toBe(first)
      expect(rowsOf()).toEqual(['A', '.B', '..C'])

      call(channels.close, first)
      expect(openVisited('B')).toBe(true)
      expect(state().current!.id).toBe(first)
      expect(rowsOf()).toEqual(['A', '.B', '..C'])
      expect(activeTitle()).toBe('B')

      const before = tabs.calls.length
      expect(openVisited('never')).toBe(false)
      expect(tabs.calls).toHaveLength(before)
      expect(() => call(channels.openVisited, 1)).toThrow(TypeError)
    })

    it('puts a closed page back into its open stack', () => {
      const { call, state, visit, rowsOf, idOf, nav } = start()
      firstTab()
      visit(1, 'A')
      visit(1, 'B')
      const pageId = idOf('B')
      call(channels.closeNode, pageId)
      expect(rowsOf()).toEqual(['A'])
      call(channels.restorePage, { stackId: state().current!.id, pageId })
      nav(1, 'https://site.example/B')
      expect(rowsOf()).toEqual(['A', '.B'])
      expect(state().current!.activeId).toBe(pageId)
    })

    it('keeps the stack that the 50-stack limit closes', () => {
      const { state, list } = start()
      for (let n = 1; n <= 51; n++) {
        vi.advanceTimersByTime(1000)
        tabs.open.add(n)
        fire({ tabId: n, type: 'opened', openerId: 1, active: true })
        fire({
          tabId: n,
          type: 'navigated',
          url: `https://site.example/${n}`,
          status: 200,
          transition: 'link',
          entry: 'new',
        })
      }
      expect(state().stacks).toHaveLength(50)
      expect(list().filter((stack) => stack.closedAt !== null)).toMatchObject([
        { title: 'https://site.example/1' },
      ])
    })

    it('follows history: deleted pages and cleared history go', () => {
      const { call, state, visit, list, pages } = start()
      firstTab()
      visit(1, 'A')
      visit(1, 'B')
      const id = state().current!.id
      call(channels.close, id)
      deletedListener!('https://site.example/A')
      expect(pages(id)).toEqual(['B'])
      clearedListener!(false)
      expect(list()).toEqual([])
    })

    it('gives pictures by page, deletes closed stacks and checks its arguments', () => {
      const { call, state, visit, list, send } = start()
      firstTab()
      visit(1, 'A')
      const stackId = state().current!.id
      expect(call(channels.historyPicture, { stackId, pageId: 1 })).toBe(
        'picture of https://site.example/A',
      )
      expect(() => call(channels.historyPicture, { stackId, pageId: 7 })).toThrow(TypeError)
      expect(() => call(channels.restorePage, { stackId: 1 })).toThrow(TypeError)
      expect(() => call(channels.restore, 'nope')).toThrow(TypeError)
      expect(() => call(channels.history, 'x'.repeat(501))).toThrow(TypeError)
      expect(() => call(channels.deleteRecord, stackId)).toThrow('closed tab')
      call(channels.close, stackId)
      call(channels.deleteRecord, stackId)
      expect(list()).toEqual([])
      expect(call(channels.historyCovers, stackId)).toEqual([])
      expect(() => call(channels.historyCovers, 1)).toThrow(TypeError)
      call(channels.requestHistory, 'lions')
      expect(send).toHaveBeenCalledWith(channels.openHistory, 'lions')
    })
  })

  describe('stack history squares', () => {
    it('picks up to four covers, last visited first, pages with pictures first', () => {
      const { call, state, visit } = setup()
      tabs.open.add(1)
      tabs.activeId = 1
      const urls = () =>
        (call(channels.historyCovers, state().current!.id) as StackCover[]).map(
          ({ url, picture }) => `${url.split('/').at(-1)}${picture ? '' : ' without'}`,
        )
      for (const name of ['A', 'B', 'bare']) {
        vi.advanceTimersByTime(1000)
        visit(1, name)
      }
      expect(urls()).toEqual(['B', 'A', 'bare without'])
      for (const name of ['C', 'D', 'E']) {
        vi.advanceTimersByTime(1000)
        visit(1, name)
      }
      expect(urls()).toEqual(['E', 'D', 'C', 'B'])
    })

    it('asks the model for summaries only on request, one request at a time', async () => {
      const { call, state, visit } = setup()
      tabs.open.add(1)
      tabs.activeId = 1
      visit(1, 'A')
      const { id } = state().current!
      const listed = () => call(channels.history, '') as RecordedStack[]
      expect(listed()).toMatchObject([{ summary: 'A', summarized: false }])
      expect(complete).not.toHaveBeenCalled()

      let answer = (_: { text: string }) => {}
      complete.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      const writing = call(channels.summarizeHistory, [id, 'gone', id]) as Promise<void>
      await expect(call(channels.summarizeHistory, [id])).rejects.toThrow('already being written')
      answer({ text: '1: Letters of the alphabet.' })
      await writing
      expect(complete).toHaveBeenCalledTimes(1)
      const { text } = complete.mock.calls[0]![0]
      expect(text).toContain('- A (site.example)')
      expect(text).not.toContain('https://')
      expect(listed()).toMatchObject([{ summary: 'Letters of the alphabet.', summarized: true }])

      complete.mockRejectedValueOnce(new Error('Not logged in'))
      await expect(call(channels.summarizeHistory, [id])).rejects.toThrow('Not logged in')
      for (const bad of [id, [1], Array.from({ length: 61 }, String)]) {
        await expect(call(channels.summarizeHistory, bad)).rejects.toThrow(TypeError)
      }
    })
  })

  describe('importStacks', () => {
    const group = (name: string, lastAt: number, titles: string[]) => ({
      name,
      lastAt,
      pages: titles.map((title, n) => ({
        url: `https://${title.toLowerCase()}.example/${name}`,
        title,
        at: lastAt - (titles.length - n) * 1000,
      })),
    })

    it('adds unopened stacks behind the user’s own, never current, and persists them', () => {
      const dir = mkdtempSync(join(tmpdir(), 'antimony-stacks-'))
      const { state, visit } = setup(dir)
      tabs.open.add(1)
      tabs.activeId = 1
      visit(1, 'Mine')
      const before = tabs.calls.length

      expect(
        importStacks([
          group('Alpha Beta', 1000, ['Alpha', 'Beta']),
          group('gamma', 9000, ['Gamma', 'Delta']),
          group('solo', 50, ['Solo']),
        ]),
      ).toEqual({ created: 2, skipped: 1 })
      expect(tabs.calls).toHaveLength(before)
      expect(
        state()
          .stacks.map((stack) => stack.name)
          .slice(1),
      ).toEqual(['gamma', 'alpha-beta'])
      expect(state().current!.id).toBe(state().stacks[0]!.id)
      expect(state().stacks.map((stack) => stack.pages)).toEqual([1, 2, 2])

      quitListeners.forEach((listener) => listener())
      const saved = JSON.parse(readFileSync(join(dir, 'stacks.json'), 'utf8'))
      expect(saved.stacks.filter((stack: { imported?: number }) => stack.imported)).toHaveLength(2)
    })

    it('skips groups mostly imported before, adds a partly new one, and opens an imported stack at its last page', () => {
      const { state, call } = setup()
      importStacks([group('alpha', 5000, ['Alpha', 'Beta'])])
      expect(importStacks([group('alpha', 5000, ['Alpha', 'Beta'])])).toEqual({
        created: 0,
        skipped: 1,
      })
      expect(importStacks([group('alpha', 5000, ['Alpha', 'Beta', 'Gamma', 'Delta'])])).toEqual({
        created: 1,
        skipped: 0,
      })
      const id = state().stacks.find((stack) => stack.name === 'alpha')!.id
      call(channels.switch, id)
      expect(tabs.calls).toContain('create 1 https://beta.example/alpha active')
      expect(state().current!.rows.map((row) => row.title)).toEqual(['Alpha', 'Beta'])
    })

    it('stops at 50 stacks without closing the user’s own', () => {
      const { state } = setup()
      const many = Array.from({ length: 60 }, (_, n) =>
        group(`g${n}`, 1000 * (n + 1), [`T${n}a`, `T${n}b`]),
      )
      expect(importStacks(many)).toEqual({ created: 50, skipped: 10 })
      expect(state().stacks).toHaveLength(50)
    })
  })
})
