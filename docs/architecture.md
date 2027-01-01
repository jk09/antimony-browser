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
│  src/app/renderer, src/features/*/ui      │              │  a WebContentsView per loaded page│
│  preload: src/app/preload + */preload.ts  │              │  session "persist:browsing"       │
│  → window.antimony.<feature>              │              │  no preload, no Node, no IPC      │
└───────────────────────────────────────────┘              └───────────────────────────────────┘
```

- **Main process = backend.** Everything with privileges lives here: creating and positioning `WebContentsView`s for pages, navigation, the browsing `session` (cookies, cache, downloads via `will-download`, permission prompts via `setPermissionRequestHandler`, request filtering via `webRequest`), and persistence under `app.getPath('userData')`. Use the built-in `node:sqlite` for history and bookmarks (no native module to rebuild) and JSON files for small settings.
- **Chrome UI = frontend.** The `BrowserWindow`'s own webContents renders the browser's own UI (stacks panel, assistant panel with the prompt, debugger) in React. It has no Node access; it calls `window.antimony.<feature>.*`, which the preload maps to `ipcRenderer.invoke`, and subscribes to events the main process sends.
- **A stack's own window** ([ADR 0033](./adr/0033-give-a-stack-a-light-window-of-its-own.md)) is a second `BrowserWindow` (`ctx.openWindow`) whose chrome UI is `src/app/renderer/StackWindow.tsx` (same document, `?view=stack`). It has an assistant of its own ([ADR 0036](./adr/0036-give-every-window-an-assistant-of-its-own.md)): features register what is about a window's page with navigation's `onPageArea`. New tabs, links and the overview act in the window they are used in ([ADR 0052](./adr/0052-keep-every-window-to-its-own-tabs.md)). An IPC handler answers only the window it was registered for; `ctx.everyWindow` reaches all. "The active page" (`getPage`) means the browser window's.
- **Web pages** are separate `WebContentsView`s added to `window.contentView` and laid out by the main process in the page area, between the stacks panel (left, or on top as breadcrumbs) and the assistant panel (right). A tab keeps recently left pages loaded in views of their own ([ADR 0054](./adr/0054-keep-the-recent-pages-of-a-tab-loaded.md)). They run on their own session partition, get no preload and can reach the app only through normal browser behaviour (navigation, `window.open`, permission requests), which the main process intercepts.
- **Results of the assistant's scripts** ([ADR 0051](./adr/0051-run-scripts-the-assistant-writes-in-a-sealed-page.md)) are `WebContentsView`s too, each with an empty in-memory session of its own that reaches no network. The main process fetches what they ask for with `executeJavaScript`; they have no preload and no IPC.

## UI notes

- Window titles: every window is `<page> – <tab> – Antimony <version>`, without the parts it doesn't have. `src/app/renderer/WindowTitle.tsx` sets the document title, `src/app/main/index.ts` adds `app.getVersion()` (a release's version comes from its tag at packaging, so it can't be built in).
- Layout: `PageArea` reports the page area's box as insets (CSS pixels) and the main process sets page view bounds, scaled by the chrome UI's zoom factor, on inset changes and `resize`. Ctrl/Cmd + / − / 0 zoom the chrome UI only (View menu, `src/app/main/menu.ts`, steps in `zoom.ts`). Ctrl+mouse wheel zooms what is under the pointer, the page or the chrome UI (`zoomWithWheel`), the ribbon's icons zoom the page (`navigation:zoom`), and Ctrl/Cmd+0 resets both; Chromium keeps a page's zoom per site. The chrome UI draws a ribbon on top of every window, always visible; on Windows and Linux the native menu bar is hidden and only handles accelerators ([ADR 0047](./adr/0047-replace-the-menu-bar-with-an-icon-ribbon.md)). Keep UI that grows with content (conversation, suggestions, forms) in the side panels, not above or below the page, so the page keeps its size. Pages sit *above* the chrome UI's webContents, so anything that must overlap a page (menus, the address bar dropdown) needs a native `Menu`, a temporary resize, a hidden page view (`setHidden`: the field of view, the overview of all stacks), or a small popup `WebContentsView`, which the chrome UI can fill itself ([ADR 0038](./adr/0038-draw-the-page-search-over-the-page-in-a-view-of-its-own.md), `src/app/renderer/PageOverlay.tsx`).
- The browser's own pages (history, skills, passwords, theme, welcome…) are drawn by the chrome UI in the page area's place and listed in a stack of their own, **system** ([ADR 0031](./adr/0031-show-the-browsers-own-pages-in-a-stack-of-their-own.md)).
- Pure code two features both need goes in `src/shared/` (e.g. `macro-args.ts`, skills' argument syntax used by the prompt), so features still import each other only through `ipc.ts` and `main.ts` (ADR 0002).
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

// src/features/navigation/ui/PageArea.tsx – React, calls window.antimony.navigation
```

Then one line each in `src/app/main/features.ts`, `src/shared/api.ts`, `src/app/preload/index.ts` and `src/app/renderer/App.tsx`.

## When something fails

- A page that can't load, crashes or hangs: navigation's `PageProblem` ([ADR 0041](./adr/0041-end-a-stuck-page-when-the-user-leaves-it.md)).
- The chrome UI: `src/app/main/revive.ts` reloads it after a crash; `src/app/renderer/Guard.tsx` replaces a part that throws with a message. Wrap a new feature's UI in a `Guard` where it mounts.
- Stored files: `createJsonStore` and `openOrSetAside` (`src/app/main/`) move a damaged file aside and `tell-damaged.ts` says so; give a new file its name in the user's words there.
- Everything else that crashes is offered as a report by feedback.

## Security baseline

Set up in `src/app/main/security.ts` and `src/app/main/ipc.ts`; see the Security rules in [CLAUDE.md](../CLAUDE.md).

- `app.enableSandbox()`, `contextIsolation`, no `nodeIntegration`, no `<webview>`, `window.open` denied unless a feature handles it.
- The chrome UI can only navigate to its own document and has a strict CSP (`index.html`).
- Web content starts with every permission denied; a feature that grants one does it through a spec and an ADR. Granted so far: full screen ([ADR 0053](./adr/0053-let-pages-fill-the-screen.md)).
- Sites see Chrome's user agent for the real engine version, without Antimony's and Electron's names (`src/app/main/user-agent.ts`, [ADR 0035](./adr/0035-name-the-browser-to-sites-as-plain-chrome.md)).
- Code the model wrote runs only in scripts' sealed page (`src/features/scripts/main/seal.ts`), never in a web page, the main process or the chrome UI.
- IPC handlers only answer the main frame of the window's chrome UI they were registered for and receive `unknown` arguments.

## Testing

| Level | Tool | Where | Runs |
|---|---|---|---|
| Unit (main, shared, pure logic) | Vitest, `electron` mocked with `vi.mock` | `*.test.ts` next to the code | `npm test`, anywhere |
| UI components | Vitest + Testing Library, `// @vitest-environment jsdom` | `ui/*.test.tsx` | `npm test`, anywhere |
| End to end | Playwright `_electron` against the built app | `e2e/*.spec.ts` | `npm run test:e2e`, needs the Electron binary and a display (`xvfb-run` on Linux) |

## Suggested feature order

Each is one spec (`spec` skill) and one folder under `src/features/`:

1. **navigation** – address bar (URL or search), one page view, back / forward / reload / stop, loading state, page title in the window title.
2. **tabs** – several page views, `window.open` and middle-click open a tab: done in navigation, with **stacks** as the tab UI (a navigation tree per tab in the left panel, and an overview to switch, [ADR 0008](./adr/0008-keep-live-tabs-and-show-each-tabs-navigation-as-a-tree.md)); still open: keyboard shortcuts.
3. **history** – record visits (`node:sqlite`), address bar suggestions, history page.
4. **bookmarks** – star button, bookmarks bar or menu.
5. **downloads** – `will-download`, progress, open / show in folder.
6. **permissions** – prompt for camera, microphone, notifications, geolocation; remember per site.
7. **find-in-page** (done: `find`), **reader view** (done: `viewer`), **zoom**, **devtools** toggle, **settings** (home page, search engine).
8. **private windows** (in-memory partition), **session restore**, **content blocking**.
9. Packaging, releases and updates (done for Windows: `release.yml`, `update`, [ADR 0055](./adr/0055-release-the-windows-installer-from-a-tag-and-update-from-github.md)); still open: code signing, macOS and Linux.
