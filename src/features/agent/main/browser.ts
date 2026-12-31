import { nextZoomFactor } from '../../../app/main/zoom'
import type { PageControls } from '../../navigation/main'
import { filledPassword } from '../../passwords/main'
import { leaveSimplified, simplify } from '../../viewer/main'
import { inspectElement, scriptSource, scrollPage } from '../shared/page-scripts'
import type { PageKey } from '../shared/tool-specs'
import { ToolError, type BrowserPort } from './tools'

/** Isolated world for the agent's page scripts: the page's own scripts can't see or alter them. */
const WORLD_ID = 1001

const keyCodes: Record<PageKey, string> = {
  Enter: 'Enter',
  Tab: 'Tab',
  Escape: 'Escape',
  Backspace: 'Backspace',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Home: 'Home',
  End: 'End',
  Space: 'Space',
}
// Keys that also produce a character event (Enter submits forms through it).
const charKeys = new Set<PageKey>(['Enter', 'Space', 'Tab'])

/** The agent's view of the navigation page view: trusted input events and isolated-world scripts. */
export function pageBrowser(page: PageControls): BrowserPort {
  const contents = () => {
    const current = page.contents()
    if (!current) throw new ToolError('No page is loaded. Use navigate first.')
    return current
  }
  return {
    state: () => page.state(),
    load: (url) => page.load(url),
    back: () => page.back(),
    forward: () => page.forward(),
    reload: () => page.reload(),
    stop: () => page.stop(),
    waitForLoad: (timeoutMs) => page.waitForLoad(timeoutMs),
    zoom(direction) {
      const target = contents()
      const factor = nextZoomFactor(target.getZoomFactor(), direction)
      target.setZoomFactor(factor)
      return Math.round(factor * 100)
    },
    simplify: (on) => simplify(contents(), on),
    hasPage: () => page.contents() !== null,
    async run(script, args) {
      const target = contents()
      // Acting needs the page itself, not its simplified copy over it.
      const acts: unknown[] = [inspectElement, scrollPage]
      if (acts.includes(script)) await leaveSimplified(target)
      return target.executeJavaScriptInIsolatedWorld(WORLD_ID, [
        { code: scriptSource(script, args) },
      ])
    },
    async capture() {
      const target = contents()
      if ((await filledPassword(target)).shown) {
        throw new ToolError(
          'Refused: the page shows a saved password as text. Ask the user to hide it first.',
        )
      }
      const image = await target.capturePage()
      const { width } = image.getSize()
      const scaled = width > 1280 ? image.resize({ width: 1280 }) : image
      const thumbnail = image.resize({ width: Math.min(width, 320) })
      return {
        data: scaled.toJPEG(80).toString('base64'),
        thumbnail: `data:image/jpeg;base64,${thumbnail.toJPEG(70).toString('base64')}`,
      }
    },
    async click(x, y) {
      const target = contents()
      target.sendInputEvent({ type: 'mouseMove', x, y })
      target.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
      target.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
    },
    async insertText(text) {
      await contents().insertText(text)
    },
    async pressKey(key) {
      const target = contents()
      await leaveSimplified(target)
      target.focus()
      const keyCode = keyCodes[key]
      target.sendInputEvent({ type: 'keyDown', keyCode })
      if (charKeys.has(key)) target.sendInputEvent({ type: 'char', keyCode })
      target.sendInputEvent({ type: 'keyUp', keyCode })
    },
  }
}
