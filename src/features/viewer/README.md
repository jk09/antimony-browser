# viewer

Shows the open page simplified, its main text and pictures in one column with the font, text size, background and column width you choose: F9, the button beside the page's title or `/viewer` turns it on and off.

## Entry points
- UI: `ui/ViewerButton.tsx` – beside the page's title in the assistant panel (`Assistant.tsx`); `ui/ViewerBar.tsx` – the settings, under `PageArea` in `App.tsx` and `StackWindow.tsx`, only while the viewer is on
- IPC: `viewer:state|toggle` (UI → main, for each window), `viewer:update` (UI → main, any window), `viewer:state-changed` (main → UI) – `ipc.ts`
- Main: `register` in `main.ts` – which pages it is on for, F9 (caught before the page sees it), File → Viewer Mode; `leaveSimplified` for features that act on the page, `simplify` to turn it on or off for a page (the assistant)
- Page: `shared/page-scripts.ts` – `showViewer` copies what is visible, lets Mozilla's Readability find the article in the copy (else takes the page's main part) and draws it over the page

## Invariants
- The page's own scripts can't reach the copy, and only listed elements and attributes are copied: no scripts, styles, forms, frames or handlers – `e2e/viewer.spec.ts`
- Leaving gives the page back as it was: scroll position, `inert`, `overflow` – `e2e/viewer.spec.ts`
- Turned on for the assistant it says whether there was anything to show – `main.test.ts › turns on and off for the assistant…`
- Text and links have at least 4.5:1 on any background – `shared/settings.test.ts`
- Stays on for the next pages of the tab, also of the one open at startup; a page without text is shown as it is, and the bar says so – `main.test.ts › stays on…`, `e2e/viewer.spec.ts`
- Find in page finds the copy only; the assistant reads the page underneath, and its clicks and typing turn the viewer off first – `e2e/viewer.spec.ts`, `e2e/prompt.spec.ts › with page access…`

## Dependencies
- Features: navigation (`onPageArea`, `focusedPageArea`); agent calls `leaveSimplified` and `simplify`
- App: `createJsonStore`, `onWebPage` (`src/app/main/web-pages.ts`), `ctx.fileMenu` (ADR 0003), `src/shared/contrast.ts`
- npm: `@mozilla/readability`, bundled as text (ADR 0042)
- Electron: `executeJavaScriptInIsolatedWorld` (world 1005), `before-input-event`
- Stored data: `userData/viewer-settings.json` (font, size, background, width)

## Security surface
- IPC: the chrome UI turns the viewer on and off and sets four validated settings. Web content: a fixed isolated-world script adds one element with a closed shadow root to the page and makes its body `inert` meanwhile; a page can notice that (ADR 0037); Readability runs in that world, on the cleaned copy only (ADR 0042). Nothing is sent anywhere.

## Feature flags
| Flag | Default | Owner | Remove by |
|---|---|---|---|
| – | | | |

Specs: quiet-column-v9k4tr, borrowed-lens-k6r2wd · ADRs: 0037, 0042
