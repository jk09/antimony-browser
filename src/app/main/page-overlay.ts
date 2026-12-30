import {
  webContents,
  WebContentsView,
  type BrowserWindow,
  type BrowserWindowConstructorOptions,
  type WebContents,
} from 'electron'
import type { OverlayBox } from '../../shared/overlay'
import type { ChromeUiIpc } from './ipc'
import { secureWebPreferences } from './security'

const parseBox = (channel: string, value: unknown): OverlayBox => {
  const box = value as OverlayBox | null
  if (
    typeof box !== 'object' ||
    box === null ||
    ![box.x, box.y, box.width, box.height].every((n) => Number.isFinite(n) && n >= 0 && n < 1e5)
  ) {
    throw new TypeError(`${channel} expects a box`)
  }
  return box
}

type CreateWindow = (options: BrowserWindowConstructorOptions) => WebContents
/** What each chrome UI may open, by name: it has a single window-open handler. */
const overlays = new WeakMap<WebContents, Map<string, CreateWindow>>()

function overlaysOf(chromeUi: WebContents): Map<string, CreateWindow> {
  const known = overlays.get(chromeUi)
  if (known) return known
  const names = new Map<string, CreateWindow>()
  overlays.set(chromeUi, names)
  chromeUi.setWindowOpenHandler(({ url, frameName }) => {
    const createWindow = url === 'about:blank' ? names.get(frameName) : undefined
    return createWindow ? { action: 'allow', createWindow } : { action: 'deny' }
  })
  return names
}

/**
 * Lets the window's chrome UI draw a popup over the page, which lies over the chrome UI: the empty
 * document it opens as `name` becomes a transparent view of its own on top (ADR 0038). The chrome
 * UI fills it (`src/app/renderer/PageOverlay.tsx`), says on the channel `place` where it goes and
 * closes it; it gets no preload and can't go anywhere. `opened` gets its webContents, to deal with
 * the shortcuts pressed in it.
 */
export function providePageOverlay(
  window: BrowserWindow,
  ipc: ChromeUiIpc,
  { name, place }: { name: string; place: string },
  opened: (contents: WebContents) => void,
): void {
  let popup: WebContentsView | null = null
  const remove = (view: WebContentsView) => {
    if (popup !== view) return
    popup = null
    if (window.isDestroyed()) return
    window.contentView.removeChildView(view)
    // The keyboard isn't left in a view that is gone.
    if (window.isFocused() && !webContents.getFocusedWebContents()) window.webContents.focus()
  }

  overlaysOf(window.webContents).set(name, (options) => {
    if (popup) remove(popup)
    const view = new WebContentsView({
      ...options,
      webPreferences: {
        ...options.webPreferences,
        ...secureWebPreferences,
        preload: undefined,
      },
    })
    const contents = view.webContents
    popup = view
    view.setBackgroundColor('#00000000')
    view.setVisible(false)
    contents.on('will-navigate', (event) => event.preventDefault())
    contents.once('destroyed', () => remove(view))
    opened(contents)
    return contents
  })

  ipc.handle(place, (value) => {
    const box = parseBox(place, value)
    if (!popup) return
    const zoom = window.webContents.getZoomFactor()
    popup.webContents.setZoomFactor(zoom)
    popup.setBounds({
      x: Math.round(box.x * zoom),
      y: Math.round(box.y * zoom),
      width: Math.ceil(box.width * zoom),
      height: Math.ceil(box.height * zoom),
    })
    if (popup.getVisible()) return
    window.contentView.addChildView(popup)
    popup.setVisible(true)
    popup.webContents.focus()
  })
}
