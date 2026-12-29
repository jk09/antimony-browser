// The find shortcuts. Pure: no electron, Node or React imports.
import type { FindStep } from '../ipc'

/** The parts of Electron's `Input` the shortcuts look at. */
export interface KeyInput {
  type: string
  key: string
  control: boolean
  meta: boolean
  alt: boolean
  shift: boolean
}

/** Ctrl/Cmd+F → open; F3 or Ctrl/Cmd+G → next, with Shift → previous; else null. */
export function findKeyFor(input: KeyInput, platform: string): 'open' | FindStep | null {
  if (input.type !== 'keyDown' || input.alt) return null
  const step = input.shift ? 'previous' : 'next'
  if (input.key === 'F3') return input.control || input.meta ? null : step
  const command =
    platform === 'darwin' ? input.meta && !input.control : input.control && !input.meta
  if (!command) return null
  const key = input.key.toLowerCase()
  if (key === 'g') return step
  return key === 'f' && !input.shift ? 'open' : null
}
