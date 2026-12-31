import { describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../app/main/features'

interface FakeItem {
  id?: string
  label: string
  role?: string
  type?: string
  visible?: boolean
  enabled?: boolean
  accelerator?: string
  submenu?: { items: FakeItem[] }
  click?: (...args: unknown[]) => void
}

const item = (label: string, extra: Partial<FakeItem> = {}): FakeItem => ({
  label,
  type: extra.submenu ? 'submenu' : 'normal',
  visible: true,
  enabled: true,
  click: vi.fn(),
  ...extra,
})

const zoomIn = item('Zoom In', { accelerator: 'CommandOrControl+Plus' })
const copy = item('', { role: 'copy' })
const menu = {
  items: [
    item('&File', {
      submenu: {
        items: [
          item('Open Location…', { id: 'open' }),
          item('', { type: 'separator' }),
          item('Quit'),
        ],
      },
    }),
    item('Edit', { submenu: { items: [copy, item('Locked', { enabled: false })] } }),
    item('View', {
      submenu: {
        items: [
          zoomIn,
          item('Zoom In', { visible: false }),
          item('Zoom', { submenu: { items: [] } }),
        ],
      },
    }),
  ],
}

class FakeContents {
  session = 'browsing'
  listeners = new Map<string, () => void>()
  id: string
  constructor(id: string) {
    this.id = id
  }
  on = (name: string, listener: () => void) => this.listeners.set(name, listener)
  focus = vi.fn(() => this.listeners.get('focus')?.())
}

const page = new FakeContents('page')
let pageContents: FakeContents | null = null
let onArea: (area: unknown) => void = () => {}
let area: unknown = null
vi.mock('electron', () => ({
  Menu: { getApplicationMenu: () => menu },
  app: { on: () => {} },
  webContents: { getAllWebContents: () => [page] },
}))
vi.mock('../navigation/main', () => ({
  onPageArea: (listener: typeof onArea) => (onArea = listener),
  pageAreaOf: () => area,
}))
const providePageOverlay = vi.fn()
vi.mock('../../app/main/page-overlay', () => ({ providePageOverlay }))

const { followKeyboard, register } = await import('./main')
const { channels, MENU_POPUP } = await import('./ipc')

function setup() {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const ipc = { handle: (channel: string, fn: never) => handlers.set(channel, fn), send: vi.fn() }
  const ctx = {
    window: { webContents: new FakeContents('chrome-ui') },
    everyWindow: ipc,
    browsingSession: 'browsing',
  }
  register(ctx as unknown as MainContext)
  // The window whose prompt runs the item.
  area = { window: ctx.window, ipc, contents: () => pageContents }
  onArea(area)
  return { ctx, call: (channel: string, ...args: unknown[]) => handlers.get(channel)!(...args) }
}

describe('menu main', () => {
  it('lists visible items as a named tree without Electron objects, separators as a mark on the next', () => {
    const { call } = setup()
    const platformKey = process.platform === 'darwin' ? 'Cmd' : 'Ctrl'
    expect(call(channels.items)).toEqual([
      {
        name: 'file',
        label: 'File',
        enabled: true,
        children: [
          { name: 'open-location', id: 'open', label: 'Open Location…', enabled: true },
          { name: 'quit', label: 'Quit', enabled: true, separated: true },
        ],
      },
      {
        name: 'edit',
        label: 'Edit',
        enabled: true,
        children: [
          { name: 'copy', id: 'copy', label: 'copy', enabled: true },
          { name: 'locked', label: 'Locked', enabled: false },
        ],
      },
      {
        name: 'view',
        label: 'View',
        enabled: true,
        children: [
          {
            name: 'zoom-in',
            label: 'Zoom In',
            accelerator: `${platformKey}+Plus`,
            enabled: true,
          },
          { name: 'zoom', label: 'Zoom', enabled: true, children: [] },
        ],
      },
    ])
  })

  it('runs an item as if clicked with the page focused, or the chrome UI before a page', () => {
    const { ctx, call } = setup()
    expect(call(channels.run, ['view', 'zoom-in'])).toEqual({ ok: true })
    expect(zoomIn.click).toHaveBeenCalledWith({}, ctx.window, ctx.window.webContents)

    pageContents = page
    expect(call(channels.run, ['edit', 'copy'])).toEqual({ ok: true })
    expect(copy.click).toHaveBeenCalledWith({}, ctx.window, pageContents)
    pageContents = null
  })

  it('reports unknown, disabled and submenu paths without running anything', () => {
    const { call } = setup()
    expect(call(channels.run, ['view', 'nope'])).toEqual({
      ok: false,
      error: 'No “nope” in View. Pick one of: zoom-in, zoom.',
    })
    expect(call(channels.run, ['edit', 'locked'])).toEqual({
      ok: false,
      error: 'Edit › Locked is disabled.',
    })
    expect(call(channels.run, ['file'])).toMatchObject({ ok: false })
  })

  it('reports an item that throws', () => {
    const { call } = setup()
    ;(zoomIn.click as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('boom')
    })
    expect(call(channels.run, ['view', 'zoom-in'])).toEqual({
      ok: false,
      error: 'View › Zoom In failed: boom',
    })
  })

  it('runs a ribbon item on what had the keyboard before the ribbon was pressed', () => {
    vi.useFakeTimers()
    try {
      const { ctx, call } = setup()
      const ui = ctx.window.webContents
      pageContents = page
      page.focus()
      vi.advanceTimersByTime(5000)
      // The press takes the keyboard from the page just before the ribbon is heard of.
      ui.focus()
      call(channels.barOpening)
      vi.advanceTimersByTime(5000)
      page.focus.mockClear()
      expect(call(channels.barPick, ['edit', 'copy'])).toEqual({ ok: true })
      expect(copy.click).toHaveBeenLastCalledWith({}, ctx.window, page)
      expect(page.focus).toHaveBeenCalled()

      // Now the prompt has it.
      ui.focus()
      vi.advanceTimersByTime(5000)
      call(channels.barOpening)
      call(channels.barPick, ['edit', 'copy'])
      expect(copy.click).toHaveBeenLastCalledWith({}, ctx.window, ui)
      ui.focus.mockClear()
      call(channels.barLeave)
      expect(ui.focus).toHaveBeenCalled()

      // A page that is gone can't take it back.
      page.focus()
      call(channels.barOpening)
      pageContents = null
      call(channels.barPick, ['edit', 'copy'])
      expect(copy.click).toHaveBeenLastCalledWith({}, ctx.window, ui)
    } finally {
      pageContents = null
      vi.useRealTimers()
    }
  })

  it('takes a return to the chrome UI for what it is, not for a press on the ribbon', () => {
    let now = 0
    const keyboard = followKeyboard(() => now)
    keyboard.focused('ui')
    expect(keyboard.origin()).toBe('ui')
    keyboard.focused('page')
    now = 1000
    keyboard.focused('ui')
    expect(keyboard.origin()).toBe('page')
    // Back from another app, with the prompt in use.
    now = 5000
    keyboard.focused('ui')
    expect(keyboard.origin()).toBe('ui')
  })

  it('draws the open folder over the page, where shortcuts wait', () => {
    providePageOverlay.mockClear()
    const { ctx } = setup()
    expect(providePageOverlay).toHaveBeenCalledWith(
      ctx.window,
      expect.anything(),
      { name: MENU_POPUP, place: channels.barPlace },
      expect.any(Function),
    )
    const contents = { setIgnoreMenuShortcuts: vi.fn() }
    providePageOverlay.mock.calls[0]![3](contents)
    expect(contents.setIgnoreMenuShortcuts).toHaveBeenCalledWith(true)
  })

  it('rejects malformed paths', () => {
    const { call } = setup()
    for (const bad of [
      undefined,
      'view zoom-in',
      [],
      [3],
      [''],
      ['x'.repeat(101)],
      Array(9).fill('view'),
    ]) {
      expect(() => call(channels.run, bad)).toThrow(TypeError)
      expect(() => call(channels.barPick, bad)).toThrow(TypeError)
    }
  })
})
