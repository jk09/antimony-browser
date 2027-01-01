# navigation

Owns the tabs: a page view for the page each shows, up to 8 more for pages the user left (ADR 0054), only the active tab's laid out in the page area the chrome UI reports. Loads web pages (from the prompt or the assistant), opens links that ask for a new window in a new tab of the same window, and tells the UI the active tab's URL, title and loading state. When a page can't load, crashes or gets stuck, it says why in plain words and offers a way on. The page fills its area from under the ribbon: its address shows in the assistant panel (prompt).

## Entry points
- UI: `ui/PageArea.tsx` – mounted in `App.tsx` and `StackWindow.tsx`; reports its box to main as page insets (CSS pixels), again on every zoom of the chrome UI and every change of its viewport or of the panels around it, in `.shell` and `.shell-main` (in a window too narrow for all of them they move the page area without resizing it)
- UI: `ui/PageProblem.tsx` – `PageProblem` (in `PageArea`, in the place of a page that couldn't load or crashed: *Try again* / *Reload page*, *Go back*) and `UnresponsiveBar` (under a page that doesn't react to input: *Wait*, *Reload page*)
- IPC: `navigation:go|back|forward|reload|stop|zoom|retry|wait|state|set-insets` (UI → main; `state`: the active tab's state, for UI that starts after a restored page; it includes the page's zoom and whether the browser's own pages, the overview or the field of view cover it), `navigation:state-changed` (main → UI) – `ipc.ts`; the bridge's `toUrl` runs in the preload, without IPC
- Main: `register` in `main.ts` – owns the tabs' `WebContentsView`s (the first is created on the first load), keeps only the active tab's shown page in the window once it has a page, under any popup over the page (stacks' search, ADR 0038), lays it out on `resize`, zoom (`chromeUiZoomed`, called by `app/main`) and inset changes (none until the UI reports them), scaling the insets by the chrome UI's zoom factor, focuses it after `navigation:go`, and opens window-open requests in a new tab, shown in the window of the page that asked (`background-tab` stays in the background). Exports `getPage()` (the controls of the browser window's active tab, incl. `setHidden` to hide the page view without resizing it, for as long as any caller wants it hidden (prompt's field of view, stacks' overview); stacks), `getTabs()` (create, activate, close, load, session history, focus, `audio`/`setMuted` for a tab's sound, and `prepare`: a tab loaded in the background whose page events are held until it is first shown; stacks), `setHistoryResolver()` (who decides what back/forward mean; stacks) and `onPageEvent()` (per tab: committed navigations with how they started – typed, link, back/forward, assistant, reload – and how they changed the session history – new, replaced, back, forward –, in-page navigations with the time since the last click or key press, failed loads, title changes, load stops, tabs opened by a page, tabs whose page closed itself, tab activation, `requested` when the user or the assistant asks something of the active tab – an address, back, forward, reload –, a tab starting or stopping sound or being muted, `attended` when the user turns to the page of another window). `getTabs().addWindow` gives a stack's own window (ADR 0033) a page area with the same IPC, acting on the tab it shows; showing a tab takes its view from the window it was in. `onPageArea()` tells of every window's page area, those opened later too: its IPC, the same controls for the page shown there (`page`), its tab and when the page changes (agent, find, history, menu, passwords, prompt, skills); `pageAreaOf(contents)` finds the area of a page or a chrome UI, `focusedPageArea()` the one of the window in use. `attended()` is the page of the window that has or last had the focus (history); everything else that says active means the browser window
- Main: `createGuest` / `endGuest` (`getTabs()`) – a tab with a view another feature made (a script's result): `contents()` is null and no page event but activation comes from it, so nothing made for web pages reaches it; `guest()` gives its view – `main.test.ts › a view another feature made`
- Main: `name`, `showKept`, `keepOnly` (`getTabs()`) – stacks names each page after its node, shows a kept one again and says which to close
- Shared: `shared/link-script.ts` – `watchLinks`, the page script that asks for a new view when a plain link is clicked
- Main: `main/page-icon.ts` – `followIcon`: each loaded page's own icon as an `icon` page event (ADR 0048), with `shared/icon-scripts.ts` running in the page
- Main: `endedOnPurpose(contents)` – whether a page's process was ended here because it was stuck (feedback)
- Shared: `shared/problem-text.ts` – a `PageProblem` in plain words
- Shared: `shared/to-url.ts` – `toUrl` (typed text → http(s) URL or null), `isWebUrl`

## Invariants
- Only `http:` / `https:` URLs are loaded; bare hosts get `https://`, `localhost` and IPs `http://` – `shared/to-url.test.ts`
- `navigation:go` and `getPage().load` validate with `toUrl` in main – `main.test.ts › rejects invalid arguments…`, `› exports page controls that only load web addresses`
- The page can't navigate itself to non-http(s) URLs – `main.test.ts › blocks page navigations to non-web URLs`
- New-window requests (`target="_blank"`, `window.open`, Ctrl/middle-click) never create a window; http(s) ones, and empty pop-ups a script fills later, open a tab with the same web preferences – `main.test.ts › opens new-window links in a new tab…`, `e2e/navigation.spec.ts`
- A script's pop-up stays linked with the page that opened it (`window.opener`), so a sign-in pop-up can answer it; links and `noopener` give no such link (ADR 0049) – `main.test.ts › keeps a pop-up linked…`, `e2e/navigation.spec.ts › links that open a new window…`, `› a sign-in pop-up…`
- A page that closes itself loses its tab, told as `closed`; tabs closed here or by the end of the app aren't – `main.test.ts › doesn’t report tabs…`
- `setHidden(true, by)` hides the active tab's view without changing its bounds, and stays in force when another tab is shown and until every `by` that hid it shows it again – `main.test.ts › hides and shows the page view…`
- A tab shows in one window at a time and isn't reloaded when it moves; addresses and reloads in another window neither touch the browser window's tab nor count as `requested` – `main.test.ts › another window`, `e2e/stacks.spec.ts › a stack opens in a window…`
- A new tab that a page opens shows in that page's window – `main.test.ts › shows a new tab its page opens there…`, `e2e/stacks.spec.ts › a new window keeps to itself…`
- `onPageArea` reports the browser window and windows opened later, with the page each shows and whether it is in view – `main.test.ts › tells other features the page of every window…`
- A prepared tab is sized to the page area, loads without being shown, and its events are emitted in order after its first `activated`; a failed load or a gone renderer marks it failed – `main.test.ts › prepares a tab in the background…`, `› marks a prepared tab failed…`
- A history resolver, when set, decides back/forward and `canGoBack`/`canGoForward` – `main.test.ts › lets a history resolver…`
- The page view fills the window minus the reported insets and follows resizes; invalid insets are rejected – `main.test.ts › lays the page view out…`, `› rejects invalid insets`
- Each committed navigation reports how it started; in-page navigations of sub-frames aren't reported – `main.test.ts › tells other features how each navigation started`, `› reports in-page navigations…`
- A tab reports whether its page plays sound, and its mute, as `audio` events: Chromium's audibility, or a player of the page (not of a frame in it) that plays with its sound on, as Chromium alone seems to have missed one on Windows (`main/page-sound.ts`; players are looked at every 1.5 s, only while one plays) – `main.test.ts › notices a playing player…`; `setMuted` changes only a known tab and reports it – `main.test.ts › reports and mutes each tab’s sound`
- At any zoom of the chrome UI the page view meets the page area's edges (insets × zoom factor) – `main.test.ts › scales the insets…`, `App.test.tsx › reports the page area again…`, `e2e/prompt.spec.ts › zooming the chrome UI…`

- A failed main-frame load (not a stopped one) or a crash hides the page view and shows why until a page commits; back then returns to the page before the failed one – `main.test.ts › pages that fail`, `ui/PageProblem.test.tsx`, `e2e/failures.spec.ts`
- A navigation that does nothing for 1.5 s makes main ask the page for a sign of life; without one in 2.5 s its process is ended and the navigation starts again. A slow server never ends a page (ADR 0041) – `main.test.ts › ends a stuck page…`, `› never ends a page that answers…`, `e2e/failures.spec.ts`
- A chrome UI that crashes no longer hides the page – `main.test.ts › shows the page again…`

- The page view starts under the ribbon and keeps its size however long the address is – `e2e/navigation.spec.ts › the page fills its area…`

- Ctrl+mouse wheel over the page zooms the page alone, one step per notch (`zoomWithWheel`), unless the page handles the wheel itself; without Ctrl the wheel scrolls – `src/app/main/zoom.test.ts`, `e2e/prompt.spec.ts › Ctrl+mouse wheel…`

- `navigation:zoom` and `PageControls.zoom` zoom the page alone, a step or back to 100 %; every window is told, as pages of a site share their zoom – `main.test.ts › zooms the page a step at a time…`
- A page (a video's button) can fill the screen: its view covers the whole window until Escape, F11, another tab, or the chrome UI making room for something (the find bar) ends it; a window that was full screen before stays so (ADR 0053) – `main.test.ts › a page that fills the screen`, `e2e/video.spec.ts`
- Covering or uncovering the page is told once – `main.test.ts › tells when the chrome UI has the page’s place`

- A page reports its icon at most once per load: the best the page names, else `/favicon.ico`; at most 4 are tried, each at most 512 KB, only http(s) or `data:` images, fetched without cookies; what the page's process returns is used only as 32 × 32 pixels – `main/page-icon.test.ts`, `shared/icon-scripts.test.ts`, `e2e/stacks.spec.ts › a tab shows the icon…`

- A clicked link, an address or a history entry of another document opens in a new view of the tab; the page before stays in view until it arrives, and again when nothing does (a download, a stop) – `main.test.ts › pages of a tab kept loaded`, `e2e/kept-pages.spec.ts › downloads, forms…`
- A kept page is shown again as it was left, without a request, and told as `navigated` (back_forward), `title` and `loaded`; what happens in it meanwhile isn't told, except sound – `main.test.ts › shows a kept page…`, `e2e/kept-pages.spec.ts › a page of the history…`
- At most `MAX_KEPT` pages are kept, in all tabs together; the one left longest ago goes first, one that plays sound last. Crashed and stuck ones go at once – `main.test.ts › closes the page left longest ago…`, `› drops a kept page…`, `› ends a stuck page…`, `e2e/kept-pages.spec.ts › closing a page…`
- A link's page gets the link's own request and the session storage, but no `opener`; links the page handles, scripted clicks, downloads and targets are left alone – `shared/link-script.test.ts`, `e2e/kept-pages.spec.ts`
- Sound and mute are a tab's, for all its loaded pages, later ones too – `main.test.ts › hears and mutes the kept pages…`

## Dependencies
- Features: – (stacks registers a history resolver)
- App: `secureWebPreferences` (`src/app/main/security.ts`), `zoomWithWheel`, `nextZoomFactor` (`src/app/main/zoom.ts`)
- Electron: `WebContentsView`, `navigationHistory`, `audio-state-changed` / `setAudioMuted`, `input-event` (only clicks, taps and key presses are timed), the `persist:browsing` session
- Stored data: – (the browsing session keeps cookies, cache and each site’s zoom as Chromium does)

## Security surface
- IPC: `navigation:go` lets the chrome UI load any http(s) URL in the page view; `set-insets` only sizes it.
- Main: `getPage()` and `onPageArea()` give other features' main code the shown page's `WebContents` (used by the agent, ADR 0004, history, ADR 0006, and menu); `getTabs()` lets stacks create, prepare, switch, focus, load, mute and close tabs (ADR 0008, 0011); `onPageEvent()` tells them where the tabs go.
- Network: main fetches the icon a page names, or its site's `/favicon.ico`, on the browsing session without cookies; it is decoded in the page's own sandboxed process, in an isolated world, never in main or the chrome UI (ADR 0048).
- Page script: `shared/link-script.ts` watches clicks in every page's main frame in an isolated world. All it can do is ask for a window, marked with a random word; main opens only http(s) addresses for it, in the same tab (ADR 0054).
- Page script: `shared/sound-script.ts` reads the state of the page's players in an isolated world and returns one word.
- Web content: sandboxed page views on the browsing session, no preload. A page, or a frame allowed to, may go full screen after a click or key press; every other permission is denied (ADR 0053). `window.open` / `target="_blank"` to an http(s) URL opens a new tab, with or without a user gesture (also from cross-origin iframes); no window is ever created. A tab opened by a script gets `window.opener` by Chromium's rules: the two pages can send each other messages and addresses, and read each other only when of one origin (ADR 0049). A page can close its own tab where Chromium lets it.

## Feature flags
| Flag | Default | Owner | Remove by |
|---|---|---|---|
| – | | | |

Specs: amber-lantern-8qp2hb, silver-thistle-qk30tb, violet-harbinger-p7w3kd, still-meridian-r4v8nc, brass-lens-z4k9qe, ember-ledger-h3x8vq, slate-compass-m5t2rw, branching-trail-k4w9zp, glass-meridian-f5y2nq, warm-harbor-p3v9sk, quiet-speaker-m8v3tz, twin-harbor-c4n8vy, paired-column-j6w3rk, slender-ribbon-u5k9wc, lofty-gallery-m7r2xd, second-lantern-p5t9wd, turning-dial-c7m4xs, hidden-needle-r3v7kp, paired-beacon-w8n3qk, sturdy-lifeline-k3v8qd, bright-gantry-w3n7kt, rooted-emblem-c5v8qn, returning-envoy-d7p4kx, sealed-atelier-n5q8vk, wide-curtain-f6m2tj, waking-pages-j6t2vq · ADRs: 0003, 0004, 0006, 0008, 0011, 0033, 0036, 0041, 0048, 0049, 0053, 0054
