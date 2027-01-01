import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  app,
  BrowserWindow,
  Menu,
  session,
  type BrowserWindowConstructorOptions,
  type MenuItemConstructorOptions,
} from 'electron'
import { chromeUiZoomed, focusedPageArea } from '../../features/navigation/main'
import { registerScriptScheme } from '../../features/scripts/main'
import { applyAppIcon } from './app-icon'
import { features, type ExtraWindow } from './features'
import { createIpcHub } from './ipc'
import { appMenuTemplate } from './menu'
import { reviveChromeUi } from './revive'
import { allowOnlyFullScreen, hardenApp, hardenChromeUi, secureWebPreferences } from './security'
import { browserUserAgent } from './user-agent'
import { tellDamaged } from './tell-damaged'
import { nextZoomFactor, zoomWithWheel, type ZoomDirection } from './zoom'

const BROWSING_PARTITION = 'persist:browsing'

function chromeUiUrl(): string {
  const devServer = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devServer) return devServer
  return pathToFileURL(join(import.meta.dirname, '../renderer/index.html')).href
}

/**
 * The chrome UI draws a ribbon (features/menu, ADR 0047). The native menu bar stays hidden, its
 * accelerators working; not `autoHideMenuBar`, with which Alt would show it. No effect on a window
 * that has no menu yet.
 */
const hideNativeMenuBar = (window: BrowserWindow) => window.setMenuBarVisibility(false)

/**
 * `Page – tab – Antimony 0.2.0`. Asked of the app, not built in: a release gets its version from
 * the tag when it is packaged, after the build.
 */
const versioned = (title: string) => `${title} ${app.getVersion()}`

/** The window's title follows the chrome UI's document title (`WindowTitle`), with the version. */
function versionedTitles(window: BrowserWindow): void {
  window.on('page-title-updated', (event, title) => {
    event.preventDefault()
    window.setTitle(versioned(title))
  })
}

/** A window with the chrome UI, locked to `url`. */
function chromeUiWindow(url: string, box: BrowserWindowConstructorOptions): BrowserWindow {
  const window = new BrowserWindow({
    ...box,
    minWidth: 480,
    minHeight: 320,
    title: versioned('Antimony'),
    show: false,
    webPreferences: {
      ...secureWebPreferences,
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      // A page view covering the whole window (assistant panel hidden) would otherwise mark the
      // chrome UI hidden and stop its rendering: it couldn't report the page area shrinking when
      // the panel comes back, so the page view would stay over the panel until a window resize.
      backgroundThrottling: false,
    },
  })
  versionedTitles(window)
  hideNativeMenuBar(window)
  applyAppIcon(window)
  window.once('ready-to-show', () => window.show())
  hardenChromeUi(window.webContents, url)
  reviveChromeUi(window.webContents)
  zoomWithWheel(window.webContents, chromeUiZoomed)
  return window
}

async function createWindow(): Promise<void> {
  const url = chromeUiUrl()
  const window = chromeUiWindow(url, { width: 1280, height: 800 })

  const browsingSession = session.fromPartition(BROWSING_PARTITION)
  allowOnlyFullScreen(browsingSession)

  // Register features before the chrome UI loads, so their IPC handlers exist when it calls them.
  const hub = createIpcHub()
  const ipc = hub.forWindow(window.webContents)
  const extraWindows = new Set<BrowserWindow>()
  const openWindow = (): ExtraWindow => {
    const { x, y } = window.getBounds()
    const extra = chromeUiWindow(url, { width: 1280, height: 800, x: x + 40, y: y + 40 })
    const { webContents } = extra
    extraWindows.add(extra)
    extra.once('closed', () => {
      extraWindows.delete(extra)
      hub.remove(webContents)
    })
    return {
      window: extra,
      ipc: hub.forWindow(webContents),
      load: () => {
        webContents.once('did-finish-load', () => {
          if (!window.isDestroyed()) webContents.setZoomFactor(window.webContents.getZoomFactor())
          chromeUiZoomed()
        })
        extra.loadURL(`${url}?view=stack`).catch((error: unknown) => {
          console.error('Could not load the window', error)
        })
      },
    }
  }
  // Every feature lives in the browser window: the others don't outlast it.
  window.once('closed', () => {
    for (const extra of extraWindows) extra.close()
  })
  const fileMenu: MenuItemConstructorOptions[] = []
  const { everyWindow } = hub
  for (const register of features) {
    await register({ window, browsingSession, ipc, everyWindow, openWindow, fileMenu })
  }
  // Ctrl/Cmd + / - / 0 zoom the chrome UI; navigation scales the page area's insets to match.
  // Ctrl+wheel zooms what is under the pointer (`zoomWithWheel`), so 0 resets the page as well.
  const zoom = (direction: ZoomDirection) => {
    const focused = BrowserWindow.getFocusedWindow()
    const chromeUi = (focused && extraWindows.has(focused) ? focused : window).webContents
    chromeUi.setZoomFactor(nextZoomFactor(chromeUi.getZoomFactor(), direction))
    chromeUiZoomed()
    if (direction === 0) focusedPageArea()?.page.zoom(0)
  }
  window.once('show', () => void tellDamaged(window))
  Menu.setApplicationMenu(Menu.buildFromTemplate(appMenuTemplate(fileMenu, process.platform, zoom)))
  hideNativeMenuBar(window)

  await window.loadURL(url)
}

hardenApp()
registerScriptScheme()
// Before any session exists, so requests, pages and workers of every session agree.
app.userAgentFallback = browserUserAgent(app.userAgentFallback)

// One browser window; a stack can get a window of its own (stacks, ADR 0033).
app.on('window-all-closed', () => app.quit())

app
  .whenReady()
  .then(createWindow)
  .catch((error: unknown) => {
    console.error('Failed to start Antimony', error)
    app.exit(1)
  })
