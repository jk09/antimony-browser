import { webContents, WebContentsView, type BrowserWindow, type WebContents } from 'electron'
import { secureWebPreferences } from '../../../app/main/security'
import type { ChromeUiIpc } from '../../../app/main/ipc'
import { channels, SEARCH_POPUP, type PopupBox } from '../ipc'

const parseBox = (value: unknown): PopupBox => {
  const box = value as PopupBox | null
  if (
    typeof box !== 'object' ||
    box === null ||
    ![box.x, box.y, box.width, box.height].every((n) => Number.isFinite(n) && n >= 0 && n < 1e5)
  ) {
    throw new TypeError(`${channels.placeSearch} expects a box`)
  }
  return box
}

/**
 * Lets the window's chrome UI draw the search popup over the page, which lies over the chrome UI:
 * the empty document it opens as `SEARCH_POPUP` becomes a transparent view of its own on top
 * (ADR 0038). The chrome UI fills it, says where it goes and closes it; it gets no preload and
 * can't go anywhere. `opened` gets its webContents, to catch the shortcuts pressed in it.
 */
export function provideSearchPopup(
  window: BrowserWindow,
  ipc: ChromeUiIpc,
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

  window.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (url !== 'about:blank' || frameName !== SEARCH_POPUP) return { action: 'deny' }
    return {
      action: 'allow',
      createWindow: (options) => {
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
      },
    }
  })

  ipc.handle(channels.placeSearch, (value) => {
    const box = parseBox(value)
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
