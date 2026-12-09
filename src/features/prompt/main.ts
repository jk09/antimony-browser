import { join } from 'node:path'
import { app, session, WebContentsView } from 'electron'
import type { MainContext } from '../../app/main/features'
import { createJsonStore } from '../../app/main/json-store'
import { denyAllPermissions, secureWebPreferences } from '../../app/main/security'
import { getPage, onPageEvent } from '../navigation/main'
import { channels, HISTORY_LIMIT, type Badge, type HistoryEntry, type HistoryKind } from './ipc'
import { BADGE_HTML, badgeActionOf, parseBadge } from './shared/badge'
import { addEntry, historyText } from './shared/history'

/** The badge view's own in-memory session: no cookies, cache or storage shared with anything. */
const BADGE_PARTITION = 'antimony-badge'

const kinds: HistoryKind[] = ['url', 'query', 'command']
const MAX_TEXT = 2000

function parseHistory(raw: unknown): HistoryEntry[] {
  if (!Array.isArray(raw)) throw new TypeError('history must be an array')
  return raw
    .filter(
      (entry): entry is HistoryEntry =>
        typeof entry === 'object' &&
        entry !== null &&
        kinds.includes(entry.kind) &&
        typeof entry.text === 'string' &&
        typeof entry.at === 'number',
    )
    .slice(0, HISTORY_LIMIT)
}

const SNAPSHOT_WIDTH = 1280

const hasCommand = (input: Electron.Input, platform: string) =>
  platform === 'darwin' ? input.meta && !input.control : input.control && !input.meta

/** Ctrl/Cmd+B pressed or held (key repeat): the assistant panel's shortcut. */
export function isToggleKey(input: Electron.Input, platform: string = process.platform): boolean {
  return (
    input.type === 'keyDown' &&
    hasCommand(input, platform) &&
    !input.alt &&
    !input.shift &&
    input.key.toLowerCase() === 'b'
  )
}

/** Ctrl/Cmd+J: show the newest ready result page. */
export function isShowResultKey(
  input: Electron.Input,
  platform: string = process.platform,
): boolean {
  return (
    input.type === 'keyDown' &&
    hasCommand(input, platform) &&
    !input.alt &&
    !input.shift &&
    input.key.toLowerCase() === 'j'
  )
}

/** Ctrl/Cmd+I: one of the prompt popup's shortcuts. */
export function isFieldOfViewKey(
  input: Electron.Input,
  platform: string = process.platform,
): boolean {
  return (
    input.type === 'keyDown' &&
    hasCommand(input, platform) &&
    !input.alt &&
    !input.shift &&
    input.key.toLowerCase() === 'i'
  )
}

/** Ctrl/Cmd+Alt+I: one of the prompt popup's shortcuts (matched by key code: Option+I types ˆ on macOS). */
export function isSidebarPromptKey(
  input: Electron.Input,
  platform: string = process.platform,
): boolean {
  return (
    input.type === 'keyDown' &&
    hasCommand(input, platform) &&
    input.alt &&
    !input.shift &&
    (input.code === 'KeyI' || input.key.toLowerCase() === 'i')
  )
}

export function register({ window, browsingSession, ipc, fileMenu }: MainContext): void {
  const store = createJsonStore(join(app.getPath('userData'), 'prompt-history.json'), {
    parse: parseHistory,
    fallback: (): HistoryEntry[] => [],
  })
  app.on('will-quit', () => store.flush())

  ipc.handle(channels.history, () => store.get())
  ipc.handle(channels.record, (value) => {
    const entry = value as { kind?: unknown; text?: unknown } | null
    if (
      typeof entry !== 'object' ||
      entry === null ||
      !kinds.includes(entry.kind as HistoryKind) ||
      typeof entry.text !== 'string' ||
      entry.text.length > MAX_TEXT
    ) {
      throw new TypeError(`${channels.record} expects { kind, text }`)
    }
    const kind = entry.kind as HistoryKind
    const text = kind === 'command' ? historyText(entry.text) : entry.text
    store.set(addEntry(store.get(), { kind, text }, Date.now()))
  })
  ipc.handle(channels.clearHistory, () => store.set([]))
  ipc.handle(channels.focusPage, () => getPage()?.contents()?.focus())
  // The page view sits above the chrome UI, so the field of view can only draw over the page
  // while the view is hidden; the chrome UI shows this snapshot in its place.
  ipc.handle(channels.coverPage, async () => {
    const page = getPage()
    const contents = page?.contents()
    let snapshot: string | null = null
    if (contents) {
      try {
        const image = await contents.capturePage()
        const { width } = image.getSize()
        const scaled = width > SNAPSHOT_WIDTH ? image.resize({ width: SNAPSHOT_WIDTH }) : image
        if (width > 0) snapshot = `data:image/jpeg;base64,${scaled.toJPEG(70).toString('base64')}`
      } catch (error) {
        console.warn('Could not capture the page', error)
      }
    }
    page?.setHidden(true)
    return snapshot
  })
  ipc.handle(channels.uncoverPage, () => getPage()?.setHidden(false))

  const openPrompt = () => {
    // The page view may have focus; the prompt lives in the chrome UI.
    window.webContents.focus()
    ipc.send(channels.open, null)
  }
  fileMenu.push({
    id: 'prompt',
    label: 'Prompt…',
    accelerator: 'CmdOrCtrl+L',
    click: openPrompt,
  })
  fileMenu.push({
    id: 'prompt-field-of-view',
    label: 'Prompt (Field of View)',
    accelerator: 'CmdOrCtrl+I',
    click: openPrompt,
  })
  fileMenu.push({
    id: 'prompt-sidebar',
    label: 'Prompt (Alternative Shortcut)',
    accelerator: 'CmdOrCtrl+Alt+I',
    click: openPrompt,
  })
  const showResult = () => {
    window.webContents.focus()
    ipc.send(channels.showResult, null)
  }
  fileMenu.push({
    id: 'prompt-show-result',
    label: 'Show Ready Result',
    accelerator: 'CmdOrCtrl+J',
    click: showResult,
  })
  const toggle = () => {
    // Showing focuses the prompt; hiding hands focus back to the page (`focusPage`).
    window.webContents.focus()
    ipc.send(channels.toggle, null)
  }
  fileMenu.push({
    id: 'prompt-toggle',
    label: 'Toggle Side Panel',
    accelerator: 'CmdOrCtrl+B',
    click: toggle,
  })

  // Ctrl/Cmd+B, I and Alt+I are caught before the page or the menu sees them: a page view doesn't
  // always pass them on to the menu accelerator (Windows), and a page may handle them itself.
  // preventDefault keeps the menu accelerator from acting a second time. A held key acts once:
  // its repeats are swallowed too, or each would reach the menu accelerator and act again.
  const catchShortcuts = (contents: Electron.WebContents) =>
    contents.on('before-input-event', (event, input) => {
      const action = isToggleKey(input)
        ? toggle
        : isFieldOfViewKey(input) || isSidebarPromptKey(input)
          ? openPrompt
          : isShowResultKey(input)
            ? showResult
            : null
      if (!action) return
      event.preventDefault()
      if (!input.isAutoRepeat) action()
    })
  catchShortcuts(window.webContents)
  app.on('web-contents-created', (_event, contents) => {
    if (contents.session === browsingSession) catchShortcuts(contents)
  })

  // The corner badge: a small view above the page view (the chrome UI is below it), with a fixed
  // document of its own and no preload. The chrome UI says what it shows and where; main draws it
  // and reports clicks, which the badge document signals by changing its fragment.
  let badgeView: WebContentsView | null = null
  let badgeLoaded: Promise<void> = Promise.resolve()
  let shown: Badge | null = null
  const ensureBadgeView = (): WebContentsView => {
    if (badgeView) return badgeView
    const badgeSession = session.fromPartition(BADGE_PARTITION)
    denyAllPermissions(badgeSession)
    const view = new WebContentsView({
      webPreferences: { ...secureWebPreferences, session: badgeSession },
    })
    view.setBackgroundColor('#00000000')
    const contents = view.webContents
    // It never leaves its own document; a click only changes the fragment.
    contents.on('will-navigate', (event) => event.preventDefault())
    contents.on('will-redirect', (event) => event.preventDefault())
    contents.on('did-navigate-in-page', (_event, url: string) => {
      const action = badgeActionOf(url)
      if (!action) return
      ipc.send(channels.badgeAction, action)
      // Keys go back to the page (or the chrome UI) rather than staying in the badge.
      const page = getPage()?.contents()
      if (page) page.focus()
      else window.webContents.focus()
    })
    catchShortcuts(contents)
    badgeLoaded = contents
      .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(BADGE_HTML)}`)
      .catch((error: unknown) => console.warn('Could not load the badge', error))
    badgeView = view
    return view
  }
  /** Puts the badge on top of the views again (a page view added later covers it). */
  const raiseBadge = () => {
    if (!badgeView || !shown) return
    window.contentView.addChildView(badgeView)
  }
  const drawBadge = async (badge: Badge | null) => {
    shown = badge
    if (!badge) {
      // Out of the window while hidden: the page views are its only children then.
      if (badgeView) window.contentView.removeChildView(badgeView)
      return
    }
    const view = ensureBadgeView()
    const zoom = window.webContents.getZoomFactor()
    const { x, y, width, height } = badge.rect
    view.setBounds({
      x: Math.round(x * zoom),
      y: Math.round(y * zoom),
      width: Math.round(width * zoom),
      height: Math.round(height * zoom),
    })
    view.webContents.setZoomFactor(zoom)
    raiseBadge()
    await badgeLoaded
    if (shown !== badge || view.webContents.isDestroyed()) return
    // The badge is validated plain data: as JSON it is a safe JavaScript expression.
    const { state, text, action, colors } = badge
    await view.webContents.executeJavaScript(
      `render(${JSON.stringify({ state, text, action, colors })})`,
    )
  }
  ipc.handle(channels.setBadge, (value) => drawBadge(parseBadge(value)))
  onPageEvent((event) => {
    if (event.type === 'activated' || event.type === 'navigated') raiseBadge()
  })
}
