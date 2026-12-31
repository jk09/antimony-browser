import { join } from 'node:path'
import readability from '@mozilla/readability/Readability.js?raw'
import readerable from '@mozilla/readability/Readability-readerable.js?raw'
import { app, type BrowserWindow, type WebContents } from 'electron'
import type { MainContext } from '../../app/main/features'
import { createJsonStore } from '../../app/main/json-store'
import { onWebPage } from '../../app/main/web-pages'
import { focusedPageArea, onPageArea, type PageAreaView } from '../navigation/main'
import { channels, defaultSettings, type ViewerMode, type ViewerState } from './ipc'
import { isViewerKey, VIEWER_SHORTCUT } from './shared/key'
import {
  leaveViewer,
  librarySource,
  restyleViewer,
  scriptSource,
  showViewer,
} from './shared/page-scripts'
import { parseSettings, parseUpdate, styleOf } from './shared/settings'

/** Isolated world of the viewer's page scripts: the page's own scripts can't see or alter them. */
const WORLD_ID = 1005
/** After a change of address without a new document, how long the page gets to draw. */
const SETTLE_MS = 800

let leave: ((contents: WebContents) => Promise<void>) | null = null

/** Shows the page as it is, for what acts on the page itself (the agent's clicks and typing). */
export async function leaveSimplified(contents: WebContents): Promise<void> {
  await leave?.(contents)
}

let turn: ((contents: WebContents, on: boolean) => Promise<ViewerMode>) | null = null

/** Turns the viewer on or off for a page (the agent's viewer_mode); how the page is shown then. */
export async function simplify(contents: WebContents, on: boolean): Promise<ViewerMode> {
  return (await turn?.(contents, on)) ?? 'none'
}

export function register({ browsingSession, everyWindow, fileMenu }: MainContext): void {
  const store = createJsonStore(join(app.getPath('userData'), 'viewer-settings.json'), {
    parse: parseSettings,
    fallback: () => defaultSettings,
  })
  app.on('before-quit', () => store.flush())

  const areas = new Map<BrowserWindow, PageAreaView>()
  /** The pages the viewer is on for; it stays on while the user goes from page to page there. */
  const pages = new Map<WebContents, 'on' | 'empty'>()

  const stateOf = (area: PageAreaView): ViewerState => {
    const contents = area.contents()
    const mode: ViewerMode = contents ? (pages.get(contents) ?? 'off') : 'none'
    return { mode, settings: store.get() }
  }
  const publish = (contents?: WebContents) => {
    for (const area of areas.values()) {
      if (!contents || area.contents() === contents) {
        area.ipc.send(channels.stateChanged, stateOf(area))
      }
    }
  }
  const run = <A>(contents: WebContents, script: (args: A) => unknown, args: A, before = '') =>
    contents.executeJavaScriptInIsolatedWorld(WORLD_ID, [
      { code: before + scriptSource(script, args) },
    ])
  const library = librarySource(readability, readerable)

  const show = async (contents: WebContents) => {
    let shown = false
    try {
      shown = (await run(contents, showViewer, styleOf(store.get()), library)) === true
    } catch (error) {
      // The page went away meanwhile, or can't run scripts: it is shown as it is.
      console.warn('Could not simplify the page', error)
    }
    const mode = shown ? 'on' : 'empty'
    // Turned off meanwhile, or nothing new.
    if (!pages.has(contents) || pages.get(contents) === mode) return
    pages.set(contents, mode)
    publish(contents)
  }
  const turnOff = async (contents: WebContents) => {
    if (!pages.delete(contents)) return
    publish(contents)
    if (contents.isDestroyed()) return
    await run(contents, leaveViewer, null).catch((error: unknown) => {
      console.warn('Could not leave the viewer', error)
    })
  }
  leave = turnOff
  const turnOn = async (contents: WebContents) => {
    if (pages.has(contents)) return
    pages.set(contents, 'on')
    publish(contents)
    await show(contents)
  }
  turn = async (contents, on) => {
    await (on ? turnOn(contents) : turnOff(contents))
    return pages.get(contents) ?? 'off'
  }
  const toggle = async (area: PageAreaView | null | undefined) => {
    const contents = area?.contents()
    // Nothing to simplify under one of the browser's own pages or the overview.
    if (!contents || !area?.inView()) return
    if (pages.has(contents)) return turnOff(contents)
    await turnOn(contents)
  }

  const catchKey = (contents: WebContents) =>
    contents.on('before-input-event', (event, input) => {
      if (!isViewerKey(input)) return
      const area = [...areas.values()].find(
        (candidate) =>
          candidate.window.webContents === contents || candidate.contents() === contents,
      )
      if (!area) return
      event.preventDefault()
      if (!input.isAutoRepeat) void toggle(area)
    })

  onPageArea((area) => {
    areas.set(area.window, area)
    area.window.once('closed', () => areas.delete(area.window))
    catchKey(area.window.webContents)
    area.ipc.handle(channels.state, () => stateOf(area))
    area.ipc.handle(channels.toggle, () => toggle(area))
    let last = ''
    // Also called while a page loads and for each new title.
    area.onPageChanged(() => {
      const state = stateOf(area)
      const key = JSON.stringify([state, area.tabId()])
      if (key === last) return
      last = key
      area.ipc.send(channels.stateChanged, state)
    })
  })
  everyWindow.handle(channels.update, (value) => {
    store.set({ ...store.get(), ...parseUpdate(value) })
    publish()
    const style = styleOf(store.get())
    for (const contents of pages.keys()) {
      run(contents, restyleViewer, style).catch((error: unknown) => {
        console.warn('Could not restyle the page', error)
      })
    }
  })

  onWebPage(browsingSession, (contents) => {
    catchKey(contents)
    const again = () => {
      if (pages.has(contents)) void show(contents)
    }
    contents.on('dom-ready', again)
    contents.on('did-stop-loading', again)
    contents.on('did-navigate-in-page', (_navigated, _url, isMainFrame) => {
      if (!isMainFrame || !pages.has(contents)) return
      setTimeout(() => {
        if (!contents.isDestroyed()) again()
      }, SETTLE_MS)
    })
    contents.once('destroyed', () => pages.delete(contents))
  })

  fileMenu.push({
    id: 'viewer',
    label: 'Viewer Mode',
    accelerator: VIEWER_SHORTCUT,
    click: () => void toggle(focusedPageArea()),
  })
}
