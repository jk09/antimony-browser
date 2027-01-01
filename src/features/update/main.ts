import { app } from 'electron'
import type { MainContext } from '../../app/main/features'
import { provideUpdater } from '../agent/main'
import { channels, type UpdateState } from './ipc'
import { createUpdater } from './main/updater'

/** The first check waits until the browser has started. */
export const FIRST_CHECK_MS = 10_000
export const CHECK_EVERY_MS = 4 * 60 * 60 * 1000

const NOT_HERE =
  'This copy of Antimony can’t update itself; only the one installed on Windows with Antimony-Setup.exe can.'

export async function register({ everyWindow, fileMenu }: MainContext): Promise<void> {
  if (process.platform !== 'win32' || !app.isPackaged) {
    everyWindow.handle(channels.state, (): UpdateState => ({ kind: 'none' }))
    everyWindow.handle(channels.run, () => {})
    provideUpdater({ run: () => Promise.reject(new Error(NOT_HERE)) })
    return
  }
  // Loaded only where it is used.
  const { nsisEngine } = await import('./main/engine')
  const updater = createUpdater(nsisEngine(), app.getVersion(), (state) =>
    everyWindow.send(channels.stateChanged, state),
  )
  const report = (error: unknown) => console.warn('Could not update', error)

  everyWindow.handle(channels.state, () => updater.state())
  // The ribbon shows how it goes, also that it failed.
  everyWindow.handle(channels.run, () => updater.update().then(() => {}, report))
  provideUpdater({ run: () => updater.update() })

  const check = () => void updater.check(false).catch(report)
  const first = setTimeout(check, FIRST_CHECK_MS)
  const regular = setInterval(check, CHECK_EVERY_MS)
  app.on('will-quit', () => {
    clearTimeout(first)
    clearInterval(regular)
  })

  fileMenu.push({
    id: 'update',
    label: 'Check for Updates',
    click: () => void updater.check(true).catch(report),
  })
}
