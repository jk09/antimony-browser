import type { WebContents } from 'electron'

const MAX_RELOADS = 3
const WITHIN_MS = 60_000

/**
 * Reloads the chrome UI after its renderer crashed. One that keeps crashing is left alone after
 * `MAX_RELOADS` in a minute; the crash report popup (feedback) is a native dialog and still shows.
 */
export function reviveChromeUi(contents: WebContents): void {
  let reloads: number[] = []
  contents.on('render-process-gone', (_event, { reason }) => {
    if (reason === 'clean-exit') return
    const now = Date.now()
    reloads = reloads.filter((at) => now - at < WITHIN_MS)
    if (reloads.length >= MAX_RELOADS) {
      console.error('The chrome UI keeps crashing; not reloading it again')
      return
    }
    reloads.push(now)
    // Not while Chromium is still handling the crash.
    setImmediate(() => {
      if (!contents.isDestroyed()) contents.reload()
    })
  })
}
