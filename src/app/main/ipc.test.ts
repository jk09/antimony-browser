import type { IpcMainInvokeEvent, WebContents } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: never) => {
      if (handlers.has(channel)) throw new Error('second handler')
      handlers.set(channel, fn)
    },
  },
}))

const { createIpcHub } = await import('./ipc')

const contents = () => ({ isDestroyed: () => false, send: vi.fn() }) as unknown as WebContents
const event = (sender: unknown, frame: unknown = { parent: null }) =>
  ({ sender, senderFrame: frame }) as unknown as IpcMainInvokeEvent

describe('createIpcHub', () => {
  beforeEach(() => handlers.clear())

  it('passes calls from the chrome UI main frame to the handler', () => {
    const chromeUi = contents()
    createIpcHub()
      .forWindow(chromeUi)
      .handle('demo:echo', (value) => value)
    expect(handlers.get('demo:echo')!(event(chromeUi), 'hi')).toBe('hi')
  })

  it('rejects calls from web pages and subframes, also on channels of every window', () => {
    const hub = createIpcHub()
    const chromeUi = contents()
    hub.forWindow(chromeUi).handle('demo:echo', (value) => value)
    hub.everyWindow.handle('demo:all', () => 'all')
    for (const channel of ['demo:echo', 'demo:all']) {
      const handler = handlers.get(channel)!
      expect(() => handler(event(contents()), 'hi')).toThrow(`Rejected ${channel}`)
      expect(() => handler(event(chromeUi, { parent: {} }), 'hi')).toThrow(`Rejected ${channel}`)
      expect(() => handler(event(chromeUi, null), 'hi')).toThrow(`Rejected ${channel}`)
    }
  })

  it('answers each window with its own handlers only, and none once it is removed', () => {
    const hub = createIpcHub()
    const [main, second] = [contents(), contents()]
    const mainIpc = hub.forWindow(main)
    const secondIpc = hub.forWindow(second)
    mainIpc.handle('demo:where', () => 'main')
    mainIpc.handle('demo:main-only', () => 'secret')
    secondIpc.handle('demo:where', () => 'second')
    const where = handlers.get('demo:where')!
    expect(where(event(main))).toBe('main')
    expect(where(event(second))).toBe('second')
    expect(() => handlers.get('demo:main-only')!(event(second))).toThrow('Rejected demo:main-only')
    expect(() => mainIpc.handle('demo:where', () => 'twice')).toThrow('already has a handler')
    hub.remove(second)
    expect(() => where(event(second))).toThrow('Rejected demo:where')
  })

  it('answers and reaches every window on shared channels', () => {
    const hub = createIpcHub()
    const [main, second] = [contents(), contents()]
    hub.forWindow(main)
    hub.everyWindow.handle('demo:theme', () => 'dark')
    hub.forWindow(second)
    expect(handlers.get('demo:theme')!(event(second))).toBe('dark')
    hub.everyWindow.send('demo:changed', 1)
    expect(main.send).toHaveBeenCalledWith('demo:changed', 1)
    expect(second.send).toHaveBeenCalledWith('demo:changed', 1)
  })
})
