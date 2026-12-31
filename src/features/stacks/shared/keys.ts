// The stack shortcuts. Pure: no electron, Node or React imports.
import type { StackCommand } from '../ipc'

/** The parts of Electron's `Input` the shortcuts look at. */
export interface KeyInput {
  type: string
  key: string
  code: string
  control: boolean
  meta: boolean
  alt: boolean
  shift: boolean
  isAutoRepeat: boolean
}

const KEYS: Record<string, StackCommand> = {
  r: 'reload',
  // The first key of a command is the one its hints show.
  t: 'new',
  n: 'new',
  w: 'close-page',
  'alt+w': 'close-branch',
  e: 'focus-tree',
  b: 'toggle-panel',
  'shift+f': 'search',
}

/**
 * Ctrl/Cmd+R, +T, +N, +W, +Alt+W, +E, +B or +Shift+F pressed (not held) → its command, else null.
 * With Alt macOS matches the key code (Option+W types ∑); elsewhere the key must be W itself,
 * because Ctrl+Alt is AltGr, which types a character with W on some layouts (| on Czech and Slovak).
 */
export function stackCommandFor(input: KeyInput, platform: string): StackCommand | null {
  const command =
    platform === 'darwin' ? input.meta && !input.control : input.control && !input.meta
  if (input.type !== 'keyDown' || input.isAutoRepeat || !command) {
    return null
  }
  const key = input.alt && platform === 'darwin' ? input.code.replace(/^Key/, '') : input.key
  return (
    KEYS[`${input.alt ? 'alt+' : ''}${input.shift ? 'shift+' : ''}${key.toLowerCase()}`] ?? null
  )
}

const ONCE: (StackCommand | null)[] = ['toggle-panel', 'close-branch']

/**
 * A repeat of a held Ctrl/Cmd+B or +Alt+W: it must not reach the menu, which would toggle the panel
 * or close pages again.
 */
export const isHeldRepeat = (input: KeyInput, platform: string): boolean =>
  input.isAutoRepeat && ONCE.includes(stackCommandFor({ ...input, isAutoRepeat: false }, platform))

/** How the shortcut of `command` reads on `platform`: `Ctrl+R`, `Cmd+R`. */
export function shortcutLabel(command: StackCommand, platform: string): string {
  const key = Object.keys(KEYS).find((candidate) => KEYS[candidate] === command)!
  return `${platform === 'darwin' ? 'Cmd' : 'Ctrl'}+${key
    .replace('shift+', 'Shift+')
    .replace('alt+', 'Alt+')
    .replace(/.$/, (letter) => letter.toUpperCase())}`
}

/** Alt+← and Alt+→ as an accelerator; on macOS they move by words in text, so Safari's keys there. */
export const pageStepKeys = (platform: string): { back: string; forward: string } =>
  platform === 'darwin'
    ? { back: 'Cmd+[', forward: 'Cmd+]' }
    : { back: 'Alt+Left', forward: 'Alt+Right' }

/** The keys of `pageStepKeys` (repeats included) → their command, else null. */
export function pageStepFor(
  input: KeyInput,
  platform: string,
): 'page-back' | 'page-forward' | null {
  if (input.type !== 'keyDown' || input.control || input.shift) return null
  const mac = platform === 'darwin'
  if (input.meta !== mac || input.alt === mac) return null
  if (input.key === (mac ? '[' : 'ArrowLeft')) return 'page-back'
  return input.key === (mac ? ']' : 'ArrowRight') ? 'page-forward' : null
}

/** What Ctrl+Tab is called in hints; the same on every platform. */
export const OVERVIEW_SHORTCUT = 'Ctrl+Tab'

/** Ctrl+Tab → next, Ctrl+Shift+Tab → previous (Ctrl on every platform, repeats included); else null. */
export function overviewKeyFor(input: KeyInput): 'next' | 'previous' | null {
  if (input.type !== 'keyDown') return null
  if (input.key !== 'Tab' || !input.control || input.meta || input.alt) return null
  return input.shift ? 'previous' : 'next'
}
