# menu

Shows a ribbon on top of every window: icons for back, forward, reload, new tab, all tabs, page zoom, viewer mode and muting all pages (with a list to mute single ones), folder buttons with the rest of the application menu (not on macOS, whose menu bar has it), and, when there is a newer version of the browser, a button to update. Runs any menu item from the prompt with `/menu`, with suggestions at each level (`/menu view zoom-in`).

## Entry points
- IPC: `menu:items` (UI → main, the menu as a tree of `MenuEntry`), `menu:run` (UI → main, a path of names) – `ipc.ts`
- Main: `register` in `main.ts` – reads `Menu.getApplicationMenu()` on every call (visible items only, no separators) and runs an item with `MenuItem.click`, targeting the window the item was typed in and its page's `WebContents` (or the chrome UI before the first page), as if clicked with the page focused
- Shared: `shared/names.ts` – label → name (`Open Location…` → `open-location`, repeats get `-2`), accelerator display per platform, path resolution with the choices at each level
- Shared: `shared/ribbon.ts` – which menu items are icons and which folder each other one is in, by id (a role in lower case for Electron's own); an item no folder names is under More
- UI: `ui/Ribbon.tsx` (icons in `ui/icons.tsx`) – mounted in `src/app/renderer/main.tsx` above the shell of every window; an open folder (`ui/FolderItems.tsx`) or the list of pages that play sound (`ui/SoundItems.tsx`), both in `ui/MenuPopup.tsx`, is drawn over the page (`PageOverlay`, ADR 0038)
- IPC: `menu:bar-opening|bar-place|bar-pick|bar-leave` (UI → main) – what had the keyboard when the ribbon was pressed, where the open folder goes, run an item there, give the keyboard back
- UI: prompt's `/menu` command (`prompt/ui/commands.ts`) and nested suggestions (`prompt/shared/suggest.ts`) use the bridge
- App: the native menu bar is hidden and only handles accelerators (`hideNativeMenuBar`, `src/app/main/index.ts`)

## Invariants
- The ribbon is always visible, and Alt neither opens a folder nor shows the native menu bar, whose accelerators work – `ui/Ribbon.test.tsx › do nothing on Alt…`, `e2e/prompt.spec.ts › the native menu bar is hidden…`
- Only commands that act at once and predictably on the interface go in the ribbon; the rest is for skills and the assistant (ADR 0047)
- Every visible menu item is an icon or in a folder (New Window and Open Tab in New Window under Tabs, Close Page and Close Page with Child Pages under Page) – `shared/ribbon.test.ts`
- Icons that can't act are dimmed: no page, nowhere to go, or the page is covered – `ui/Ribbon.test.tsx › wait while there is no page…`, `e2e/menu.spec.ts`
- The speaker shows one of three states: a page plays (waves, accent colour), sound is muted and none is heard (crossed out), or neither (bare). It mutes every loaded page, or in the muted state unmutes them; the arrow beside it lists only the pages that play sound, as playing or muted, in the order of the tabs, and a click on a row toggles it, keeping the list open – `ui/Ribbon.test.tsx › Ribbon sound`, `e2e/menu.spec.ts › the speaker mutes every page…`
- Every button fits the narrowest window – `e2e/menu.spec.ts › every button…`
- The update button stands at the right end, only while update has something to tell; its words go in a narrow window – `ui/Ribbon.test.tsx › Ribbon update`, `e2e/menu.spec.ts › every button…`
- An open folder never moves the page, and the ribbon acts on what had the keyboard before, which gets it back – `main.test.ts › runs a ribbon item on…`, `e2e/menu.spec.ts`
- Only visible, enabled leaf items run; unknown names and submenu paths list the choices instead – `main.test.ts`, `shared/names.test.ts`
- `menu:run` and `menu:bar-pick` take 1–8 non-empty names of at most 100 characters – `main.test.ts › rejects malformed paths`
- Items run against the page when there is one – `main.test.ts › runs an item as if clicked…`

## Dependencies
- Features: navigation (`onPageArea`, `pageAreaOf` from its `main.ts`); the icons use navigation's, viewer's and stacks' (`sound`, `muteAll`, `setMuted`) bridges, its update button update's; prompt calls this feature's bridge
- Electron: `Menu`, `MenuItem.click`; the menu itself is built by the app shell (`src/app/main/menu.ts`, ADR 0003)
- Stored data: –

## Security surface
- IPC: the chrome UI can run any visible, enabled application menu item – from the prompt or the ribbon. An open folder is an empty document without a preload that can't navigate. Web content: –

## Feature flags
| Flag | Default | Owner | Remove by |
|---|---|---|---|
| – | | | |

Spec: slate-compass-m5t2rw, paired-beacon-w8n3qk, standing-lintel-r5v8qk, bright-gantry-w3n7kt, hushed-gantry-p4v8dk, single-petal-v7m2kd, named-harvest-t5k8wq, rising-tide-m4k7wq · ADRs: 0003, 0007, 0036, 0038, 0045, 0047, 0055
