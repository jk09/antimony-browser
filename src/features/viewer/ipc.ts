export const channels = {
  state: 'viewer:state',
  toggle: 'viewer:toggle',
  update: 'viewer:update',
  stateChanged: 'viewer:state-changed',
} as const

export const fonts = [
  { id: 'system', label: 'System', css: 'system-ui, sans-serif' },
  { id: 'arial', label: 'Arial', css: 'Arial, Helvetica, "Liberation Sans", sans-serif' },
  { id: 'verdana', label: 'Verdana', css: 'Verdana, "DejaVu Sans", Geneva, sans-serif' },
  { id: 'georgia', label: 'Georgia', css: 'Georgia, "DejaVu Serif", serif' },
  { id: 'times', label: 'Times', css: '"Times New Roman", Times, "Liberation Serif", serif' },
  {
    id: 'mono',
    label: 'Monospace',
    css: 'Consolas, Menlo, "DejaVu Sans Mono", "Liberation Mono", monospace',
  },
] as const

export type FontId = (typeof fonts)[number]['id']

export const backgrounds = [
  { label: 'White', color: '#ffffff' },
  { label: 'Paper', color: '#faf4e6' },
  { label: 'Grey', color: '#d9dcdf' },
  { label: 'Dark', color: '#22252a' },
  { label: 'Black', color: '#000000' },
] as const

/** Text size in pixels. */
export const SIZE = { min: 12, max: 32, step: 1 } as const
/** Column width in characters of the text. */
export const WIDTH = { min: 40, max: 160, step: 5 } as const

export interface ViewerSettings {
  font: FontId
  size: number
  /** `#rrggbb`, lower case; the text colour follows from it. */
  background: string
  width: number
}

export const defaultSettings: ViewerSettings = {
  font: 'georgia',
  size: 18,
  background: '#faf4e6',
  width: 70,
}

/**
 * The page of a window: none; shown as it is (`off`); simplified (`on`); or `empty`: the viewer is
 * on, but the page has no text to show, so it is shown as it is.
 */
export type ViewerMode = 'none' | 'off' | 'on' | 'empty'

export interface ViewerState {
  mode: ViewerMode
  /** The same for every page and window, kept after a restart. */
  settings: ViewerSettings
}

/** Showing the page of this window simplified. */
export interface ViewerApi {
  state(): Promise<ViewerState>
  /** Turns the viewer on or off for the shown page's tab. */
  toggle(): Promise<void>
  update(settings: Partial<ViewerSettings>): Promise<void>
  onStateChanged(listener: (state: ViewerState) => void): () => void
}
