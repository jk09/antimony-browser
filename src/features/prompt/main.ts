import { join } from 'node:path'
import { app } from 'electron'
import type { MainContext } from '../../app/main/features'
import { createJsonStore } from '../../app/main/json-store'
import { focusedPageArea, onPageArea, pageAreaOf } from '../navigation/main'
import { focusSystemPage } from '../stacks/main'
import { channels, HISTORY_LIMIT, type HistoryEntry, type HistoryKind } from './ipc'
import { addEntry, historyText } from './shared/history'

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

/**
 * Ctrl/Cmd+Alt+B pressed or held (key repeat): the assistant panel's shortcut. macOS matches the
 * key code (Option+B types ∫); elsewhere the key must be B itself, because Ctrl+Alt is AltGr, which
 * types a character with B on some layouts ({ on Czech and Slovak ones).
 */
export function isToggleKey(input: Electron.Input, platform: string = process.platform): boolean {
  return (
    input.type === 'keyDown' &&
    hasCommand(input, platform) &&
    input.alt &&
    !input.shift &&
    (input.key.toLowerCase() === 'b' || (platform === 'darwin' && input.code === 'KeyB'))
  )
}

/** Ctrl/Cmd+I: the field-of-view prompt's shortcut. */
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

/** Ctrl/Cmd+Alt+I: the sidebar prompt's shortcut (matched by key code: Option+I types ˆ on macOS). */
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

export function register({ browsingSession, everyWindow, fileMenu }: MainContext): void {
  const store = createJsonStore(join(app.getPath('userData'), 'prompt-history.json'), {
    parse: parseHistory,
    fallback: (): HistoryEntry[] => [],
  })
  app.on('will-quit', () => store.flush())

  // What was typed is remembered once, for the prompts of all windows.
  everyWindow.handle(channels.history, () => store.get())
  everyWindow.handle(channels.record, (value) => {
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
  everyWindow.handle(channels.clearHistory, () => store.set([]))
  onPageArea((area) => {
    const { page } = area
    area.ipc.handle(channels.focusPage, () => {
      if (!(area.main && focusSystemPage())) area.contents()?.focus()
    })
    // The page view sits above the chrome UI, so the field of view can only draw over the page
    // while the view is hidden; the chrome UI shows this snapshot in its place.
    area.ipc.handle(channels.coverPage, async () => {
      // A hidden page (one that couldn't load) has nothing to show, and may never paint.
      const contents = area.inView() ? area.contents() : null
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
      page.setHidden(true, 'prompt')
      return snapshot
    })
    area.ipc.handle(channels.uncoverPage, () => page.setHidden(false, 'prompt'))
    catchShortcuts(area.window.webContents)
  })

  /** Tells a window's prompt what to do: by default the one of the window with the focus. */
  const tell =
    (channel: string) =>
    (area = focusedPageArea()) => {
      if (!area) return
      // The page view may have focus; the prompt lives in the chrome UI. Hiding the panel hands the
      // focus back to the page (`focusPage`).
      area.window.webContents.focus()
      area.ipc.send(channel, null)
    }
  const openSidebarPrompt = tell(channels.open)
  const openFieldOfView = tell(channels.fieldOfView)
  const toggle = tell(channels.toggle)
  fileMenu.push(
    {
      id: 'prompt',
      label: 'Prompt…',
      accelerator: 'CmdOrCtrl+L',
      click: () => openSidebarPrompt(),
    },
    {
      id: 'prompt-sidebar',
      label: 'Assistant Prompt',
      accelerator: 'CmdOrCtrl+Alt+I',
      click: () => openSidebarPrompt(),
    },
    {
      id: 'prompt-field-of-view',
      label: 'Field of View Prompt…',
      accelerator: 'CmdOrCtrl+I',
      click: () => openFieldOfView(),
    },
    {
      id: 'prompt-toggle',
      label: 'Toggle Assistant',
      accelerator: 'CmdOrCtrl+Alt+B',
      click: () => toggle(),
    },
  )

  // Ctrl/Cmd+Alt+B, I and Alt+I are caught before the page or the menu sees them: a page view doesn't
  // always pass them on to the menu accelerator (Windows), and a page may handle them itself.
  // preventDefault keeps the menu accelerator from acting a second time. A held key acts once:
  // its repeats are swallowed too, or each would reach the menu accelerator and act again.
  function catchShortcuts(contents: Electron.WebContents) {
    contents.on('before-input-event', (event, input) => {
      const action = isToggleKey(input)
        ? toggle
        : isFieldOfViewKey(input)
          ? openFieldOfView
          : isSidebarPromptKey(input)
            ? openSidebarPrompt
            : null
      if (!action) return
      event.preventDefault()
      if (!input.isAutoRepeat) action(pageAreaOf(contents) ?? undefined)
    })
  }
  app.on('web-contents-created', (_event, contents) => {
    if (contents.session === browsingSession) catchShortcuts(contents)
  })
}
