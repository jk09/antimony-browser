import type { OverlayBox } from '../../shared/overlay'

export const channels = {
  items: 'menu:items',
  run: 'menu:run',
  barOpening: 'menu:bar-opening',
  barPlace: 'menu:bar-place',
  barPick: 'menu:bar-pick',
  barLeave: 'menu:bar-leave',
} as const

/** The name of the window the chrome UI opens for a menu of the menu bar, over the page. */
export const MENU_POPUP = 'menu-bar'

/** An application menu item as the chrome UI sees it. Separators and hidden items are left out. */
export interface MenuEntry {
  /** What `/menu` takes for this item: its label in lower case, unique among its siblings. */
  name: string
  label: string
  /** Shortcut for this platform, e.g. `Ctrl+L`. */
  accelerator?: string
  enabled: boolean
  /** A separator comes before it. */
  separated?: true
  /** Set for submenus. */
  children?: MenuEntry[]
}

export type RunResult = { ok: true } | { ok: false; error: string }

/** Limits on `menu:run`'s path. */
export const MAX_PATH = 8
export const MAX_NAME = 100

export interface MenuApi {
  /** The application menu's items, top-level menus first. */
  items(): Promise<MenuEntry[]>
  /** Runs the item at `path` (names, top-level menu first) as if clicked with the page focused. */
  run(path: string[]): Promise<RunResult>
  /** To be called when a menu of the menu bar is about to open: remembers what has the keyboard. */
  barOpening(): Promise<void>
  /** Shows the open menu's view (the window opened as `MENU_POPUP`) there, over the page. */
  barPlace(box: OverlayBox): Promise<void>
  /** Runs the item as `run`, on what had the keyboard when the menu opened: the page or the chrome UI. */
  barPick(path: string[]): Promise<RunResult>
  /** Gives the keyboard back to what had it when the menu opened. */
  barLeave(): Promise<void>
}
