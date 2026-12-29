# navigation

Owns the tabs: one page view per tab, only the active one laid out in the page area the chrome UI reports. Loads web pages (from the prompt or the assistant), opens links that ask for a new window in a new tab, and tells the UI the active tab's URL, title and loading state. The page fills its area from the top: its address shows in the assistant panel (prompt); only a stack in a window of its own has an address bar.

## Entry points
- UI: `ui/AddressBar.tsx` – mounted over `PageArea` in `StackWindow.tsx` only (a stack in a window of its own has no assistant panel to show the address): a 26 px bar with the active tab's address; a click turns it into a text box (address selected); the copy icon at its end is always there and copies what the bar shows in one click
- UI: `ui/PageArea.tsx` – mounted in `App.tsx` and `StackWindow.tsx`; reports its box to main as page insets (CSS pixels), again on every zoom of the chrome UI and every change of its viewport (the menu bar shown with Alt changes the content size without a window `resize`) or of the panels beside it (in a window too narrow for all of them they move the page area without resizing it)
- IPC: `navigation:go|back|forward|reload|stop|state|set-insets` (UI → main; `state`: the active tab's state, for UI that starts after a restored page), `navigation:state-changed` (main → UI) – `ipc.ts`; the bridge's `toUrl` runs in the preload, without IPC
- Main: `register` in `main.ts` – owns one `WebContentsView` per tab (the first is created on the first load), keeps only the active tab's view in the window once it has a page, lays it out on `resize`, zoom (`chromeUiZoomed`, called by `app/main`) and inset changes (none until the UI reports them), scaling the insets by the chrome UI's zoom factor, focuses it after `navigation:go`, and opens window-open requests in a new tab (`background-tab` stays in the background). Exports `getPage()` (the active tab's controls, incl. `setHidden` to hide the page view without resizing it, for as long as any caller wants it hidden (prompt's field of view, stacks' overview); agent, history, menu, prompt), `getTabs()` (create, activate, close, load, session history, focus, `audio`/`setMuted` for a tab's sound, and `prepare`: a tab loaded in the background whose page events are held until it is first shown; stacks), `setHistoryResolver()` (who decides what back/forward mean; stacks) and `onPageEvent()` (per tab: committed navigations with how they started – typed, link, back/forward, assistant, reload – and how they changed the session history – new, replaced, back, forward –, in-page navigations with the time since the last click or key press, failed loads, title changes, load stops, tabs opened by a page, tab activation, `requested` when the user or the assistant asks something of the active tab – an address, back, forward, reload –, a tab starting or stopping sound or being muted, `attended` when the user turns to the page of another window). `getTabs().addWindow` gives a stack's own window (ADR 0033) a page area with the same IPC, acting on the tab it shows; showing a tab takes its view from the window it was in. `onPageArea()` tells of every window's page area, its page and when that changes (find). `attended()` is the page of the window that has or last had the focus (history); everything else that says active means the browser window
- Shared: `shared/to-url.ts` – `toUrl` (typed text → http(s) URL or null), `isWebUrl`

## Invariants
- Only `http:` / `https:` URLs are loaded; bare hosts get `https://`, `localhost` and IPs `http://` – `shared/to-url.test.ts`
- `navigation:go` and `getPage().load` validate with `toUrl` in main – `main.test.ts › rejects invalid arguments…`, `› exports page controls that only load web addresses`
- The page can't navigate itself to non-http(s) URLs – `main.test.ts › blocks page navigations to non-web URLs`
- New-window requests (`target="_blank"`, `window.open`, Ctrl/middle-click) never create a window; http(s) ones open a tab with the same web preferences – `main.test.ts › opens new-window links in a new tab…`, `e2e/navigation.spec.ts`
- `setHidden(true, by)` hides the active tab's view without changing its bounds, and stays in force when another tab is shown and until every `by` that hid it shows it again – `main.test.ts › hides and shows the page view…`
- A tab shows in one window at a time and isn't reloaded when it moves; addresses and reloads in another window neither touch the browser window's tab nor count as `requested` – `main.test.ts › another window`, `e2e/stacks.spec.ts › a stack opens in a window…`
- `onPageArea` reports the browser window and windows opened later, with the page each shows and whether it is in view – `main.test.ts › tells other features the page of every window…`
- A prepared tab is sized to the page area, loads without being shown, and its events are emitted in order after its first `activated`; a failed load or a gone renderer marks it failed – `main.test.ts › prepares a tab in the background…`, `› marks a prepared tab failed…`
- A history resolver, when set, decides back/forward and `canGoBack`/`canGoForward` – `main.test.ts › lets a history resolver…`
- The page view fills the window minus the reported insets and follows resizes; invalid insets are rejected – `main.test.ts › lays the page view out…`, `› rejects invalid insets`
- Each committed navigation reports how it started; in-page navigations of sub-frames aren't reported – `main.test.ts › tells other features how each navigation started`, `› reports in-page navigations…`
- A tab reports Chromium's audibility and its mute as `audio` events; `setMuted` changes only a known tab and reports it – `main.test.ts › reports and mutes each tab’s sound`
- At any zoom of the chrome UI the page view meets the page area's edges (insets × zoom factor) – `main.test.ts › scales the insets…`, `App.test.tsx › reports the page area again…`, `e2e/prompt.spec.ts › zooming the chrome UI…`

- In the address bar Enter loads a web address through `navigation:go`; anything else stays in the box with "Not a web address" and is never sent to the assistant; Escape or focus leaving the bar puts the page's address back – `ui/AddressBar.test.tsx`
- In the main window the page view starts at the top of the window and keeps its size however long the address is – `e2e/navigation.spec.ts › the page fills its area…`

- The copy icon copies the address without opening the text box, and the box's text while editing, keeping focus where it is – `ui/AddressBar.test.tsx › copies…`

- Ctrl+mouse wheel over the page zooms the page alone, one step per notch (`zoomWithWheel`), unless the page handles the wheel itself; without Ctrl the wheel scrolls – `src/app/main/zoom.test.ts`, `e2e/prompt.spec.ts › Ctrl+mouse wheel…`

## Dependencies
- Features: – (stacks registers a history resolver)
- App: `secureWebPreferences` (`src/app/main/security.ts`), `zoomWithWheel` (`src/app/main/zoom.ts`)
- Electron: `WebContentsView`, `navigationHistory`, `audio-state-changed` / `setAudioMuted`, `input-event` (only clicks, taps and key presses are timed), the `persist:browsing` session
- Stored data: – (the browsing session keeps cookies, cache and each site’s zoom as Chromium does)

## Security surface
- IPC: `navigation:go` lets the chrome UI load any http(s) URL in the page view; `set-insets` only sizes it.
- Main: `getPage()` gives other features' main code the active tab's `WebContents` (used by the agent, ADR 0004, history, ADR 0006, and menu); `getTabs()` lets stacks create, prepare, switch, focus, load, mute and close tabs (ADR 0008, 0011); `onPageEvent()` tells them where the tabs go.
- Web content: sandboxed page views on the browsing session, no preload. `window.open` / `target="_blank"` to an http(s) URL opens a new tab without an opener, with or without a user gesture (also from cross-origin iframes); no window is ever created.

## Feature flags
| Flag | Default | Owner | Remove by |
|---|---|---|---|
| – | | | |

Specs: amber-lantern-8qp2hb, silver-thistle-qk30tb, violet-harbinger-p7w3kd, still-meridian-r4v8nc, brass-lens-z4k9qe, ember-ledger-h3x8vq, slate-compass-m5t2rw, branching-trail-k4w9zp, glass-meridian-f5y2nq, warm-harbor-p3v9sk, quiet-speaker-m8v3tz, twin-harbor-c4n8vy, paired-column-j6w3rk, slender-ribbon-u5k9wc, lofty-gallery-m7r2xd, second-lantern-p5t9wd, turning-dial-c7m4xs, hidden-needle-r3v7kp · ADRs: 0003, 0004, 0006, 0008, 0011, 0033
