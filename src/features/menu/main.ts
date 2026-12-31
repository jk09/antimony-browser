import { Menu, type BrowserWindow, type MenuItem, type WebContents } from 'electron'
import type { MainContext } from '../../app/main/features'
import { providePageOverlay } from '../../app/main/page-overlay'
import { onWebPage } from '../../app/main/web-pages'
import { onPageArea, pageAreaOf } from '../navigation/main'
import { channels, MAX_NAME, MAX_PATH, MENU_POPUP, type MenuEntry, type RunResult } from './ipc'
import { cleanLabel, formatAccelerator, resolve, uniqueNames } from './shared/names'

interface Node extends MenuEntry {
  item: MenuItem
  children?: Node[]
}

/** The menu's visible items as a tree; separators only mark the item after them. */
export function menuTree(menu: Menu | null, platform: string): Node[] {
  const visible = (menu?.items ?? []).filter((item) => item.visible)
  const items = visible.filter((item) => item.type !== 'separator')
  const separated = new Set(visible.filter((_, at) => visible[at - 1]?.type === 'separator'))
  const labels = items.map((item) => cleanLabel(item.label || item.role || ''))
  const names = uniqueNames(labels)
  return items.map((item, index) => ({
    item,
    name: names[index]!,
    ...((item.id || item.role) && { id: item.id || item.role!.toLowerCase() }),
    label: labels[index]!,
    ...(typeof item.accelerator === 'string' && {
      accelerator: formatAccelerator(item.accelerator, platform),
    }),
    enabled: item.enabled,
    ...(item !== items[0] && separated.has(item) && { separated: true as const }),
    ...(item.submenu && { children: menuTree(item.submenu, platform) }),
  }))
}

/** The tree without Electron objects, for IPC. */
function entries(nodes: Node[]): MenuEntry[] {
  return nodes.map(({ item: _, children, ...entry }) => ({
    ...entry,
    ...(children && { children: entries(children) }),
  }))
}

export function parsePath(value: unknown, channel: string = channels.run): string[] {
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > MAX_PATH ||
    !value.every((name) => typeof name === 'string' && name.length > 0 && name.length <= MAX_NAME)
  ) {
    throw new TypeError(`${channel} expects 1–${MAX_PATH} names of at most ${MAX_NAME} characters`)
  }
  return value as string[]
}

/** A press on the ribbon gives the chrome UI the keyboard at most this long before it is heard of. */
const PRESS_MS = 300

/**
 * Follows whether the page or the chrome UI of a window has the keyboard. Pressing the ribbon takes
 * it from the page, so `origin` answers with what had it just before.
 */
export function followKeyboard(now: () => number = Date.now) {
  let holder: 'page' | 'ui' = 'ui'
  let before: 'page' | 'ui' = 'ui'
  let since = -Infinity
  return {
    focused(next: 'page' | 'ui') {
      if (next === holder) return
      before = holder
      holder = next
      since = now()
    },
    origin: () => (holder === 'ui' && now() - since < PRESS_MS ? before : holder),
  }
}

export function register({ browsingSession, everyWindow }: MainContext): void {
  const tree = () => menuTree(Menu.getApplicationMenu(), process.platform)

  everyWindow.handle(channels.items, () => entries(tree()))
  const run = (path: string[], window: BrowserWindow, page: WebContents | null): RunResult => {
    const found = resolve(tree(), path)
    if ('error' in found) return { ok: false, error: found.error }
    // As if clicked in a native menu with the page focused: Edit items act on the page, not on the
    // prompt that was just used to run them. Items with their own click ignore the target.
    const target = page ?? window.webContents
    try {
      ;(found.item.item.click as (...args: unknown[]) => void)({}, window, target)
      return { ok: true }
    } catch (error) {
      return {
        ok: false,
        error: `${found.labels.join(' › ')} failed: ${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }
  const keyboards = new WeakMap<BrowserWindow, ReturnType<typeof followKeyboard>>()
  onWebPage(browsingSession, (page) =>
    page.on('focus', () => {
      const area = pageAreaOf(page)
      if (area) keyboards.get(area.window)?.focused('page')
    }),
  )
  onPageArea((area) => {
    const { ipc, window } = area
    ipc.handle(channels.run, (value) => run(parsePath(value), window, area.contents()))

    // The ribbon the chrome UI draws (ADR 0047). Its items act where the user was, like a native one's.
    const keyboard = followKeyboard()
    keyboards.set(window, keyboard)
    window.webContents.on('focus', () => keyboard.focused('ui'))
    let origin: 'page' | 'ui' = 'ui'
    const giveBack = () => {
      const page = origin === 'page' ? area.contents() : null
      ;(page ?? window.webContents).focus()
      return page
    }
    ipc.handle(channels.barOpening, () => {
      origin = keyboard.origin()
    })
    ipc.handle(channels.barLeave, () => void giveBack())
    ipc.handle(channels.barPick, (value) => {
      const path = parsePath(value, channels.barPick)
      return run(path, window, giveBack())
    })
    // As in a native menu, shortcuts wait until it is closed.
    providePageOverlay(window, ipc, { name: MENU_POPUP, place: channels.barPlace }, (contents) =>
      contents.setIgnoreMenuShortcuts(true),
    )
  })
}
