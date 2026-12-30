// The viewer's shortcut. Pure: no electron, Node or React imports.

/** The parts of Electron's `Input` the shortcut looks at. */
export interface KeyInput {
  type: string
  key: string
  control: boolean
  meta: boolean
  alt: boolean
  shift: boolean
}

export const VIEWER_SHORTCUT = 'F9'

export const isViewerKey = (input: KeyInput): boolean =>
  input.type === 'keyDown' &&
  input.key === VIEWER_SHORTCUT &&
  !(input.control || input.meta || input.alt || input.shift)
