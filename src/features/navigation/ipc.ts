export const channels = {
  go: 'navigation:go',
  back: 'navigation:back',
  forward: 'navigation:forward',
  reload: 'navigation:reload',
  stop: 'navigation:stop',
  retry: 'navigation:retry',
  wait: 'navigation:wait',
  state: 'navigation:state',
  zoom: 'navigation:zoom',
  setInsets: 'navigation:set-insets',
  stateChanged: 'navigation:state-changed',
} as const

/** Why the page isn't there or doesn't work. */
export interface PageProblem {
  /** `unresponsive`: the page is still shown but doesn't react to input. */
  kind: 'load' | 'crashed' | 'unresponsive'
  url: string
  /** Chromium's net error of a failed load, as a number and by name (`ERR_NAME_NOT_RESOLVED`). */
  code?: number
  error?: string
}

export interface NavigationState {
  /** '' until the first page is loaded. */
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  /** The page's zoom factor; 1 is 100 %. Chromium keeps it per site. */
  zoom: number
  /** The browser's own pages, the overview or the field of view have the page's place. */
  covered: boolean
  problem?: PageProblem
  /** Not a web page but the result of a script: `url` is ''. */
  guest?: true
}

/** 1 zooms in, -1 zooms out, 0 resets to 100 %. */
export type ZoomStep = 1 | -1 | 0

/** Space the chrome UI covers on each side of the window, in CSS pixels; the page gets the rest. */
export interface PageInsets {
  top: number
  right: number
  bottom: number
  left: number
}

export interface NavigationApi {
  /** Loads `url` in the page view. Main rejects anything `toUrl` doesn't accept. */
  go(url: string): Promise<void>
  back(): Promise<void>
  forward(): Promise<void>
  reload(): Promise<void>
  stop(): Promise<void>
  /** Zooms the page, not the chrome UI. */
  zoom(step: ZoomStep): Promise<void>
  /** Loads the page with a problem again; a stuck one is ended first. */
  retry(): Promise<void>
  /** Gives a page that doesn't respond more time. */
  wait(): Promise<void>
  /** Lays the page view out inside the window minus `insets`. */
  setInsets(insets: PageInsets): Promise<void>
  /** The active tab's state now, for UI that starts after the page (a restored stack). */
  state(): Promise<NavigationState>
  /** Called after navigations, title changes and loading changes. Returns an unsubscribe function. */
  onStateChanged(listener: (state: NavigationState) => void): () => void
  /** Typed text → http(s) URL, or null if it isn't a web address (runs in the preload, no IPC). */
  toUrl(input: string): string | null
}
