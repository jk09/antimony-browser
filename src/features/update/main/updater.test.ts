import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateState } from '../ipc'
import { ANSWER_MS, createUpdater, type Engine } from './updater'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

function setup(newest: string | null = '0.2.0') {
  const engine = {
    check: vi.fn<Engine['check']>(async () => newest),
    download: vi.fn<Engine['download']>(async () => {}),
    install: vi.fn(),
  }
  const shown: UpdateState[] = []
  const updater = createUpdater(engine, '0.1.0', (state) => shown.push(state))
  return { engine, updater, shown }
}
const offline = () => Promise.reject(new Error('net::ERR_INTERNET_DISCONNECTED'))

describe('createUpdater', () => {
  it('shows a newer version and downloads nothing by itself', async () => {
    const { engine, updater, shown } = setup()
    expect(await updater.check(false)).toBe('0.2.0')
    await updater.check(false)
    expect(shown).toEqual([{ kind: 'available', version: '0.2.0' }])
    expect(engine.download).not.toHaveBeenCalled()
  })

  it('says nothing about a regular check that finds nothing or fails', async () => {
    const { engine, updater, shown } = setup(null)
    await updater.check(false)
    engine.check.mockImplementation(offline)
    await expect(updater.check(false)).rejects.toThrow()
    expect(shown).toEqual([])
  })

  it('keeps offering a version when a later check fails, and takes it back when it is withdrawn', async () => {
    const { engine, updater } = setup()
    await updater.check(false)
    engine.check.mockImplementationOnce(offline)
    await expect(updater.check(false)).rejects.toThrow()
    expect(updater.state()).toEqual({ kind: 'available', version: '0.2.0' })
    engine.check.mockResolvedValueOnce(null)
    await updater.check(false)
    expect(updater.state()).toEqual({ kind: 'none' })
  })

  it('answers a check the user asked for, for a while', async () => {
    const { engine, updater, shown } = setup(null)
    await updater.check(true)
    engine.check.mockImplementationOnce(offline)
    await expect(updater.check(true)).rejects.toThrow()
    expect(shown).toEqual([
      { kind: 'checking' },
      { kind: 'current', version: '0.1.0' },
      { kind: 'checking' },
      { kind: 'failed' },
    ])
    vi.advanceTimersByTime(ANSWER_MS)
    expect(updater.state()).toEqual({ kind: 'none' })
  })

  it('downloads on the first update, showing how far it is, and restarts on the next', async () => {
    const { engine, updater, shown } = setup()
    await updater.check(false)
    engine.download.mockImplementation(async (onPercent) =>
      [0.5, 40.2, 40.9, 100].forEach(onPercent),
    )
    expect(await updater.update()).toMatch(/0\.2\.0 is downloaded/)
    expect(shown.slice(1)).toEqual([
      ...[0, 40, 100].map((percent) => ({ kind: 'downloading', version: '0.2.0', percent })),
      { kind: 'ready', version: '0.2.0' },
    ])
    expect(engine.install).not.toHaveBeenCalled()
    await updater.check(true)
    expect(engine.check).toHaveBeenCalledTimes(2)
    expect(await updater.update()).toMatch(/Restarting/)
    expect(engine.install).toHaveBeenCalledOnce()
  })

  it('downloads once when asked twice', async () => {
    const { engine, updater } = setup()
    await Promise.all([updater.update(), updater.update()])
    expect(engine.check).toHaveBeenCalledOnce()
    expect(engine.download).toHaveBeenCalledOnce()
    expect(engine.install).not.toHaveBeenCalled()
  })

  it('offers the version again after a failed download', async () => {
    const { engine, updater } = setup()
    engine.download.mockImplementationOnce(offline)
    await expect(updater.update()).rejects.toThrow('Couldn’t download Antimony 0.2.0')
    expect(updater.state()).toEqual({ kind: 'available', version: '0.2.0', failed: true })
    await updater.update()
    expect(updater.state()).toEqual({ kind: 'ready', version: '0.2.0' })
  })

  it('says when there is nothing to update to, or no way to tell', async () => {
    const { engine, updater } = setup(null)
    expect(await updater.update()).toBe('Antimony 0.1.0 is the newest version.')
    engine.check.mockImplementation(offline)
    await expect(updater.update()).rejects.toThrow('Couldn’t check for updates')
  })
})
