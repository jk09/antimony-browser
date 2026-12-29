import { app, BrowserWindow, type WebContents } from 'electron'
import type { MainContext } from '../../app/main/features'
import { onPageArea, type PageAreaView } from '../navigation/main'
import { channels, MAX_TEXT, type FindResult, type FindStep } from './ipc'
import { findKeyFor } from './shared/keys'

/** Finds text in the page one window shows. */
function createFinder(area: PageAreaView) {
  /** The page the bar was opened for; null while the bar is closed. */
  let page: WebContents | null = null
  let text = ''
  /** The last search or step; answers to earlier ones are dropped. */
  let request = 0
  /** The bar was opened while the page was loading: it is meant for the page that is coming. */
  let arriving = false

  const found = (_event: unknown, result: Electron.Result) => {
    if (result.requestId !== request) return
    // Chromium counts in rounds: until the last one, a missing match may still turn up.
    if (!result.finalUpdate && result.activeMatchOrdinal < 1) return
    area.ipc.send(channels.resultChanged, {
      matches: result.matches,
      active: result.activeMatchOrdinal,
    } satisfies FindResult)
  }

  const clear = (action: 'clearSelection' | 'keepSelection') => {
    if (text !== '' && page && !page.isDestroyed()) page.stopFindInPage(action)
    text = ''
    request = 0
  }
  /** Ends the search; returns the page it was in. */
  const end = () => {
    const left = page
    clear('keepSelection')
    page = null
    left?.off('found-in-page', found)
    left?.off('did-navigate', navigated)
    left?.off('did-stop-loading', loaded)
    return left
  }
  /** The page went away under the bar: another document, another tab, a closed window. */
  const leave = () => {
    if (!page) return
    end()
    area.ipc.send(channels.closed, null)
  }

  const navigated = () => {
    if (!arriving) leave()
  }
  const search = () => {
    if (page && text !== '') request = page.findInPage(text, { findNext: true })
  }
  const loaded = () => {
    if (!arriving) return
    arriving = false
    // What was typed meanwhile was searched for in the page before, or in half of this one.
    // Unmarked first: searching for the same text again would go on from the match it had.
    if (page && text !== '') page.stopFindInPage('clearSelection')
    search()
  }

  const open = () => {
    const contents = area.contents()
    // Nothing to search under one of the browser's own pages, the overview or the field of view.
    if (!contents || !area.inView()) return
    if (page !== contents) {
      end()
      page = contents
      page.on('found-in-page', found)
      page.on('did-navigate', navigated)
      page.on('did-stop-loading', loaded)
    }
    arriving = page.isLoadingMainFrame()
    // The page view may have the focus; the bar lives in the chrome UI.
    area.window.webContents.focus()
    area.ipc.send(channels.open, null)
  }
  const step = (direction: FindStep) => {
    if (!page || text === '') return
    // Electron's `findNext` is true for a new search, false to go on with the last one.
    request = page.findInPage(text, { forward: direction === 'next', findNext: false })
  }

  area.onPageChanged(() => {
    if (area.contents() !== page) leave()
  })
  area.ipc.handle(channels.search, (value) => {
    if (typeof value !== 'string' || value.length > MAX_TEXT) {
      throw new TypeError(`${channels.search} expects a text of at most ${MAX_TEXT} characters`)
    }
    if (!page) return
    if (value === '') return clear('clearSelection')
    text = value
    search()
  })
  area.ipc.handle(channels.step, (value) => {
    if (value !== 'next' && value !== 'previous') {
      throw new TypeError(`${channels.step} expects 'next' or 'previous'`)
    }
    step(value)
  })
  area.ipc.handle(channels.close, () => {
    end()?.focus()
  })

  return {
    /** Whether these are the window's chrome UI or the page it shows. */
    has: (contents: WebContents) =>
      contents === area.window.webContents || contents === area.contents(),
    run(command: 'open' | FindStep) {
      // Without a search to go on with, the step keys open the bar, which has the last text.
      if (command === 'open' || text === '') open()
      else step(command)
    },
  }
}

export function register({ window, browsingSession, fileMenu }: MainContext): void {
  const finders = new Map<BrowserWindow, ReturnType<typeof createFinder>>()

  // Caught before the page or the menu sees them, like the other features' shortcuts: a page view
  // doesn't always pass them on to the menu accelerator (Windows).
  const catchKeys = (contents: WebContents) =>
    contents.on('before-input-event', (event, input) => {
      const command = findKeyFor(input, process.platform)
      if (!command) return
      const finder = [...finders.values()].find((candidate) => candidate.has(contents))
      if (!finder) return
      event.preventDefault()
      if (command === 'open' && input.isAutoRepeat) return
      finder.run(command)
    })

  onPageArea((area) => {
    finders.set(area.window, createFinder(area))
    area.window.once('closed', () => finders.delete(area.window))
    catchKeys(area.window.webContents)
  })
  app.on('web-contents-created', (_event, contents) => {
    if (contents.session === browsingSession) catchKeys(contents)
  })

  fileMenu.push({
    id: 'find',
    label: 'Find in Page…',
    accelerator: 'CmdOrCtrl+F',
    click: () => {
      const focused = BrowserWindow.getFocusedWindow()
      const finder = (focused && finders.get(focused)) ?? finders.get(window)
      finder?.run('open')
    },
  })
}
