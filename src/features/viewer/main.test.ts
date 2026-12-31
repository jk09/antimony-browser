import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { MenuItemConstructorOptions } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../app/main/features'

const mocks = vi.hoisted(() => ({
  app: null as unknown as EventEmitter & { getPath: () => string },
  onArea: null as ((area: unknown) => void) | null,
  focused: null as unknown,
}))
vi.mock('electron', () => ({
  get app() {
    return mocks.app
  },
  webContents: { getAllWebContents: () => [] },
}))
vi.mock('../navigation/main', () => ({
  onPageArea: (listener: never) => (mocks.onArea = listener),
  focusedPageArea: () => mocks.focused,
}))

const { leaveSimplified, register, simplify } = await import('./main')
const { channels, defaultSettings } = await import('./ipc')

const session = {}

class FakePage extends EventEmitter {
  session = session
  /** What the page script answers: whether there was something to show. */
  content = true
  scripts: string[] = []
  isDestroyed = () => false
  executeJavaScriptInIsolatedWorld = vi.fn(
    async (world: number, [{ code }]: [{ code: string }]) => {
      expect(world).toBe(1005)
      this.scripts.push(/\(function ((show|restyle|leave)Viewer)\b/.exec(code)![1]!)
      return this.content
    },
  )
}
const newPage = () => {
  const page = new FakePage()
  mocks.app.emit('web-contents-created', {}, page)
  return page
}

function newWindow() {
  const handlers = new Map<string, () => unknown>()
  const send = vi.fn()
  let changed = () => {}
  const area = {
    window: Object.assign(new EventEmitter(), { webContents: new FakePage() }),
    page: newPage() as FakePage | null,
    shown: true,
    ipc: { handle: (channel: string, fn: never) => handlers.set(channel, fn), send },
    contents: () => area.page,
    tabId: () => 1,
    inView: () => area.shown,
    onPageChanged: (listener: () => void) => (changed = listener),
    toggle: () => handlers.get(channels.toggle)!(),
    mode: () => (handlers.get(channels.state)!() as { mode: string }).mode,
    lastSent: () => send.mock.calls.at(-1)?.[1].mode,
    show(page: FakePage | null) {
      area.page = page
      changed()
    },
  }
  mocks.onArea!(area)
  return area
}

let dir: string
let fileMenu: MenuItemConstructorOptions[]
let update: (value: unknown) => void

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'viewer-'))
  mocks.app = Object.assign(new EventEmitter(), { getPath: () => dir })
  fileMenu = []
  const everyWindow = { handle: (_channel: string, fn: never) => (update = fn), send: vi.fn() }
  register({ browsingSession: session, everyWindow, fileMenu } as unknown as MainContext)
})

describe('viewer', () => {
  it('turns on and off with the button, F9 and the menu', async () => {
    const area = newWindow()
    const page = area.page!
    expect(area.mode()).toBe('off')
    await area.toggle()
    expect([area.mode(), area.lastSent()]).toEqual(['on', 'on'])
    const press = (more = {}) => {
      const event = { preventDefault: vi.fn() }
      page.emit('before-input-event', event, { type: 'keyDown', key: 'F9', ...more })
      return event.preventDefault.mock.calls.length
    }
    expect(press()).toBe(1)
    expect(area.mode()).toBe('off')
    // Held: caught, but once is enough.
    expect(press({ isAutoRepeat: true })).toBe(1)
    expect(area.mode()).toBe('off')
    mocks.focused = area
    ;(fileMenu[0]!.click as () => void)()
    expect(area.mode()).toBe('on')
    expect(page.scripts).toEqual(['showViewer', 'leaveViewer', 'showViewer'])
  })

  it('does nothing without a page in view', async () => {
    const area = newWindow()
    area.shown = false
    await area.toggle()
    expect(area.mode()).toBe('off')
    area.show(null)
    await area.toggle()
    expect(area.mode()).toBe('none')
  })

  it('stays on for the next pages of the tab, and says when one has nothing to show', async () => {
    const area = newWindow()
    const page = area.page!
    await area.toggle()
    page.content = false
    page.emit('dom-ready')
    await vi.waitFor(() => expect(area.lastSent()).toBe('empty'))
    page.content = true
    page.emit('did-stop-loading')
    await vi.waitFor(() => expect(area.lastSent()).toBe('on'))
    // Another tab has its own.
    area.show(newPage())
    expect(area.lastSent()).toBe('off')
    area.page!.emit('dom-ready')
    expect(area.page!.scripts).toEqual([])
  })

  it('applies changed settings to every simplified page and keeps them', async () => {
    const [one, two, plain] = [newWindow(), newWindow(), newWindow()]
    await one.toggle()
    await two.toggle()
    update({ size: 24 })
    expect(one.page!.scripts.at(-1)).toBe('restyleViewer')
    expect(two.page!.scripts.at(-1)).toBe('restyleViewer')
    expect(plain.page!.scripts).toEqual([])
    expect(() => update({ size: 240 })).toThrow(TypeError)
    mocks.app.emit('before-quit')
    expect(JSON.parse(readFileSync(join(dir, 'viewer-settings.json'), 'utf8'))).toEqual({
      ...defaultSettings,
      size: 24,
    })
  })

  it('turns on and off for the assistant, and says when there is nothing to show', async () => {
    const area = newWindow()
    const page = area.page as never
    expect(await simplify(page, true)).toBe('on')
    expect(area.mode()).toBe('on')
    // Already on: nothing to do.
    expect(await simplify(page, true)).toBe('on')
    expect(area.page!.scripts).toEqual(['showViewer'])
    expect(await simplify(page, false)).toBe('off')
    area.page!.content = false
    expect(await simplify(page, true)).toBe('empty')
  })

  it('gives the page back to what acts on it', async () => {
    const area = newWindow()
    await area.toggle()
    await leaveSimplified(area.page as never)
    expect(area.page!.scripts.at(-1)).toBe('leaveViewer')
    expect(area.lastSent()).toBe('off')
  })
})
