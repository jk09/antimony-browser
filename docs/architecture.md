# Architecture

Antimony is a minimal Chromium-based browser built on [Electron](https://www.electronjs.org/) with TypeScript everywhere and React for the browser's own UI. Why this stack: [ADR 0001](./adr/0001-build-on-electron-with-typescript-and-react.md). Why feature slices: [ADR 0002](./adr/0002-organise-code-as-feature-slices-across-processes.md).

## Processes

```
┌──────────────────────────── main process (Node + Electron APIs) ─────────────────────────────┐
│  src/app/main/index.ts   app lifecycle, window, security defaults, registers features        │
│  src/features/*/main.ts  the "backend": page views, navigation, sessions, downloads,         │
│                          permissions, storage (node:sqlite / JSON under userData)            │
└───────────────▲──────────────────────────────────────────────────────┬───────────────────────┘
                │ ctx.ipc.handle (invoke)            ctx.ipc.send (events) │   owns / positions
┌───────────────┴───────────────────────────┐              ┌───────────▼───────────────────────┐
│ chrome UI renderer (React, sandboxed)     │              │ page renderers (sandboxed)        │
│  src/app/renderer, src/features/*/ui      │              │  one WebContentsView per tab      │
│  preload: src/app/preload + */preload.ts  │              │  session "persist:browsing"       │
│  → window.antimony.<feature>              │              │  no preload, no Node, no IPC      │
└───────────────────────────────────────────┘              └───────────────────────────────────┘
```

- **Main process = backend.** Everything with privileges lives here: creating and positioning `WebContentsView`s for pages, navigation, the browsing `session` (cookies, cache, downloads via `will-download`, permission prompts via `setPermissionRequestHandler`, request filtering via `webRequest`), and persistence under `app.getPath('userData')`. Use the built-in `node:sqlite` for history and bookmarks (no native module to rebuild) and JSON files for small settings.
- **Chrome UI = frontend.** The `BrowserWindow`'s own webContents renders the browser's own UI (the side panel with the stacks tree, the prompt popup, result pages, debugger) in React. It has no Node access; it calls `window.antimony.<feature>.*`, which the preload maps to `ipcRenderer.invoke`, and subscribes to events the main process sends.
- **Web pages** are separate `WebContentsView`s added to `window.contentView` and laid out by the main process in the page area (the whole window while the side panel is hidden). They run on their own session partition, get no preload and can reach the app only through normal browser behaviour (navigation, `window.open`, permission requests), which the main process intercepts.

## UI notes

- Layout: `PageArea` reports the page area's box as insets (CSS pixels) and the main process sets page view bounds, scaled by the chrome UI's zoom factor, on inset changes and `resize`. Ctrl/Cmd + / − / 0 zoom the chrome UI only (View menu, `src/app/main/menu.ts`, steps in `zoom.ts`); page zoom is a separate feature. The menu bar is auto-hidden (Alt shows it) and `/menu` in the prompt reaches every item ([ADR 0007](./adr/0007-hide-the-menu-bar-and-reach-menu-items-from-the-prompt.md)). Never resize the page area for UI that comes and goes: the prompt popup and approvals hide the page view and show a snapshot in its place, result pages are drawn where the page view was (a stack without a tab, [ADR 0023](./adr/0023-draw-assistant-result-pages-in-the-chrome-ui-over-the-page-area.md)), and the side panel only changes size when the user toggles or drags it. Pages sit *above* the chrome UI's webContents, so anything that must overlap a visible page needs a native `Menu` or a small `WebContentsView` of its own, like the corner badge ([ADR 0024](./adr/0024-show-the-assistant-s-status-in-a-sandboxed-corner-badge-view.md)).
- The app shell (`src/app/renderer`) owns the layout no single feature owns: the side panel (`SidePanel.tsx`), whose header and overlay slots features fill from `App.tsx`, beside navigation's `PageArea`. Pure code two features both need goes in `src/shared/` (e.g. `macro-args.ts`, skills' argument syntax used by the prompt), so features still import each other only through `ipc.ts` and `main.ts` (ADR 0002).
- Keyboard shortcuts must work while a page has focus: define them as application `Menu` accelerators in the main process (items pushed onto `ctx.fileMenu`, [ADR 0003](./adr/0003-build-the-application-menu-from-feature-contributions.md)) or `before-input-event` on page views, not DOM key handlers in the UI.
- Styling stays plain CSS with custom properties and `prefers-color-scheme`; add a UI library only with an ADR.
- App icon: `resources/icons/antimony-{light,dark}.svg` are the sources; `node scripts/render-icons.mjs` renders the 512 × 512 PNGs Electron loads and, from the dark tile, `antimony.ico` (Windows) and `antimony.icns` (macOS, Apple's icon grid) for packaging (spec folded-crest-q8m3wd), which `electron-builder.yml` uses ([ADR 0020](./adr/0020-package-with-electron-builder-unsigned-built-in-ci-on-tags.md)). Runtime code reads them through `app.getAppPath()`, which is the asar in a packaged app. `src/app/main/app-icon.ts` sets the one matching the system theme (`nativeTheme`) on the window (Windows, Linux) or dock (macOS) and swaps it when the theme changes (spec summit-mark-v4n7qe).

## A feature slice

Example: `navigation` (see [src/features/CLAUDE.md](../src/features/CLAUDE.md) for the rules).

```ts
// src/features/navigation/ipc.ts – shared contract, no runtime imports
export const channels = { go: 'navigation:go', stateChanged: 'navigation:state-changed' } as const
export interface NavigationState { url: string; canGoBack: boolean; canGoForward: boolean }
export interface NavigationApi {
  go(input: string): Promise<void>
  onStateChanged(listener: (state: NavigationState) => void): () => void
}

// src/features/navigation/main.ts – main process
export function register({ window, browsingSession, ipc }: MainContext) {
  const page = new WebContentsView({ webPreferences: { ...secureWebPreferences, session: browsingSession } })
  window.contentView.addChildView(page)
  ipc.handle(channels.go, async (input) => {
    if (typeof input !== 'string') throw new TypeError('input must be a string')
    await page.webContents.loadURL(toUrl(input))
  })
  page.webContents.on('did-navigate', () => ipc.send(channels.stateChanged, stateOf(page)))
}

// src/features/navigation/preload.ts – bridge
export const navigationBridge: NavigationApi = {
  go: (input) => ipcRenderer.invoke(channels.go, input),
  onStateChanged: (listener) => {
    const wrapped = (_: unknown, state: NavigationState) => listener(state)
    ipcRenderer.on(channels.stateChanged, wrapped)
    return () => ipcRenderer.off(channels.stateChanged, wrapped)
  },
}

// src/features/navigation/ui/AddressBar.tsx – React, calls window.antimony.navigation
```

Then one line each in `src/app/main/features.ts`, `src/shared/api.ts`, `src/app/preload/index.ts` and `src/app/renderer/App.tsx`.

## Security baseline

Set up in `src/app/main/security.ts` and `src/app/main/ipc.ts`; see the Security rules in [CLAUDE.md](../CLAUDE.md).

- `app.enableSandbox()`, `contextIsolation`, no `nodeIntegration`, no `<webview>`, `window.open` denied unless a feature handles it.
- The chrome UI can only navigate to its own document and has a strict CSP (`index.html`).
- Web content starts with every permission denied; a feature that grants one does it through a spec and an ADR.
- IPC handlers only answer the chrome UI's main frame and receive `unknown` arguments.

## Testing

| Level | Tool | Where | Runs |
|---|---|---|---|
| Unit (main, shared, pure logic) | Vitest, `electron` mocked with `vi.mock` | `*.test.ts` next to the code | `npm test`, anywhere |
| UI components | Vitest + Testing Library, `// @vitest-environment jsdom` | `ui/*.test.tsx` | `npm test`, anywhere |
| End to end | Playwright `_electron` against the built app | `e2e/*.spec.ts` | `npm run test:e2e`, needs the Electron binary and a display (`xvfb-run` on Linux) |

## Suggested feature order

Each is one spec (`spec` skill) and one folder under `src/features/`:

1. **navigation** – address bar (URL or search), one page view, back / forward / reload / stop, loading state, page title in the window title.
2. **tabs** – several page views, `window.open` and middle-click open a tab: done in navigation, with **stacks** as the tab UI (a navigation tree per tab in the panel header, [ADR 0008](./adr/0008-keep-live-tabs-and-show-each-tabs-navigation-as-a-tree.md)); still open: keyboard shortcuts.
3. **history** – record visits (`node:sqlite`), address bar suggestions, history page.
4. **bookmarks** – star button, bookmarks bar or menu.
5. **downloads** – `will-download`, progress, open / show in folder.
6. **permissions** – prompt for camera, microphone, notifications, geolocation; remember per site.
7. **find-in-page**, **zoom**, **devtools** toggle, **settings** (home page, search engine).
8. **private windows** (in-memory partition), **session restore**, **content blocking**.
9. Packaging and auto-update (electron-builder, code signing) – a build concern rather than a feature folder.
