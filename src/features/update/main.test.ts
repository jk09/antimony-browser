import type { MenuItemConstructorOptions } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../app/main/features'
import { channels } from './ipc'

const app = { isPackaged: true, getVersion: () => '0.1.0', on: vi.fn() }
vi.mock('electron', () => ({ app }))
let port: { run(): Promise<string> }
vi.mock('../agent/main', () => ({ provideUpdater: (given: typeof port) => (port = given) }))
const engine = {
  check: vi.fn(async () => '0.2.0'),
  download: vi.fn(async () => {}),
  install: vi.fn(),
}
const nsisEngine = vi.fn(() => engine)
vi.mock('./main/engine', () => ({ nsisEngine }))
const { register, FIRST_CHECK_MS, CHECK_EVERY_MS } = await import('./main')

const platform = process.platform
const on = (name: string) => Object.defineProperty(process, 'platform', { value: name })
beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  app.isPackaged = true
  on('win32')
})
afterEach(() => {
  vi.useRealTimers()
  on(platform)
})

async function setup() {
  const handlers = new Map<string, () => unknown>()
  const send = vi.fn()
  const fileMenu: MenuItemConstructorOptions[] = []
  const everyWindow = {
    handle: (channel: string, handler: () => unknown) => handlers.set(channel, handler),
    send,
  }
  await register({ everyWindow, fileMenu } as unknown as MainContext)
  return { call: (channel: string) => handlers.get(channel)!(), send, fileMenu }
}

describe('update', () => {
  it('checks after the start and then regularly, and tells every window', async () => {
    const { call, send } = await setup()
    expect(engine.check).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS)
    expect(engine.check).toHaveBeenCalledOnce()
    const found = { kind: 'available', version: '0.2.0' }
    expect(send).toHaveBeenCalledWith(channels.stateChanged, found)
    expect(call(channels.state)).toEqual(found)
    await vi.advanceTimersByTimeAsync(2 * CHECK_EVERY_MS)
    expect(engine.check).toHaveBeenCalledTimes(3)
  })

  it('does the same for the ribbon and for the assistant and /update', async () => {
    const { call } = await setup()
    await call(channels.run)
    expect(engine.download).toHaveBeenCalledOnce()
    await port.run()
    expect(engine.install).toHaveBeenCalledOnce()
  })

  it('does nothing outside the browser installed on Windows, and says why', async () => {
    for (const [name, packaged] of [
      ['linux', true],
      ['darwin', true],
      ['win32', false],
    ] as const) {
      on(name)
      app.isPackaged = packaged
      const { call, fileMenu } = await setup()
      await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS)
      expect(call(channels.state)).toEqual({ kind: 'none' })
      expect(fileMenu).toEqual([])
      await expect(port.run()).rejects.toThrow('can’t update itself')
    }
    expect(nsisEngine).not.toHaveBeenCalled()
  })
})
