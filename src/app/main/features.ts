import type { BrowserWindow, MenuItemConstructorOptions, Session } from 'electron'
import { register as agent } from '../../features/agent/main'
import { register as appearance } from '../../features/appearance/main'
import { register as feedback } from '../../features/feedback/main'
import { register as find } from '../../features/find/main'
import { register as history } from '../../features/history/main'
import { register as importFeature } from '../../features/import/main'
import { register as linkSummaries } from '../../features/link-summaries/main'
import { register as menu } from '../../features/menu/main'
import { register as navigation } from '../../features/navigation/main'
import { register as passwords } from '../../features/passwords/main'
import { register as prompt } from '../../features/prompt/main'
import { register as scripts } from '../../features/scripts/main'
import { register as skills } from '../../features/skills/main'
import { register as stacks } from '../../features/stacks/main'
import { register as translate } from '../../features/translate/main'
import { register as update } from '../../features/update/main'
import { register as viewer } from '../../features/viewer/main'
import { register as welcome } from '../../features/welcome/main'
import type { ChromeUiIpc } from './ipc'

/** A window besides the browser window; it closes with it. */
export interface ExtraWindow {
  window: BrowserWindow
  /** Answers only what is registered here (and `everyWindow`). */
  ipc: ChromeUiIpc
  /** Loads the chrome UI; to be called once the handlers are registered. */
  load(): void
}

/** What a feature's main-process side gets at startup. */
export interface MainContext {
  /** The browser window. Its own webContents is the chrome UI (src/app/renderer). */
  window: BrowserWindow
  /** Session for web content, separate from the chrome UI's default session. */
  browsingSession: Session
  /** Sender-checked IPC with the browser window's chrome UI. Use this, not ipcMain directly. */
  ipc: ChromeUiIpc
  /**
   * The same for the chrome UI of every window, for what is the same in all of them (settings, the
   * lists the prompt suggests). What is about a window's page is registered per window with
   * navigation's `onPageArea`.
   */
  everyWindow: ChromeUiIpc
  /** Opens another window with the chrome UI of one stack (src/app/renderer/StackWindow.tsx). */
  openWindow: () => ExtraWindow
  /**
   * Items for the application menu's File menu. The app builds the menu once every feature is
   * registered (src/app/main/menu.ts); features never call Menu.setApplicationMenu themselves.
   */
  fileMenu: MenuItemConstructorOptions[]
}

/** A feature's main-process entry point (`register` in src/features/<feature>/main.ts). */
export type RegisterFeature = (ctx: MainContext) => void | Promise<void>

// One entry per feature, sorted by name. Removing a feature removes its entry.
export const features: RegisterFeature[] = [
  agent,
  appearance,
  feedback,
  find,
  history,
  importFeature,
  linkSummaries,
  menu,
  navigation,
  passwords,
  prompt,
  scripts,
  skills,
  stacks,
  translate,
  update,
  viewer,
  welcome,
]
