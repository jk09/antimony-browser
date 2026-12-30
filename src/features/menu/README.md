# menu

Shows the application menu as a bar in Antimony's own style on top of every window, always visible (not on macOS, which has its own), and runs any item from the prompt with `/menu`, with suggestions at each level (`/menu view zoom-in`).

## Entry points
- IPC: `menu:items` (UI → main, the menu as a tree of `MenuEntry`), `menu:run` (UI → main, a path of names) – `ipc.ts`
- Main: `register` in `main.ts` – reads `Menu.getApplicationMenu()` on every call (visible items only, no separators) and runs an item with `MenuItem.click`, targeting the window the item was typed in and its page's `WebContents` (or the chrome UI before the first page), as if clicked with the page focused
- Shared: `shared/names.ts` – label → name (`Open Location…` → `open-location`, repeats get `-2`), accelerator display per platform, path resolution with the choices at each level
- UI: `ui/MenuBar.tsx` – the bar, mounted in `src/app/renderer/main.tsx` above the shell of every window; an open menu is drawn over the page (`PageOverlay`, ADR 0038)
- IPC: `menu:bar-opening|bar-place|bar-pick|bar-leave` (UI → main) – what had the keyboard when a menu opened, where the menu goes, run an item there, give the keyboard back
- UI: prompt's `/menu` command (`prompt/ui/commands.ts`) and nested suggestions (`prompt/shared/suggest.ts`) use the bridge
- App: the native menu bar is hidden and only handles accelerators (`hideNativeMenuBar`, `src/app/main/index.ts`)

## Invariants
- The bar is always visible, and Alt neither opens it nor shows the native one, whose accelerators work – `ui/MenuBar.test.tsx › does nothing on Alt…`, `e2e/prompt.spec.ts › the native menu bar is hidden…`
- A menu never moves the page, and its items act on what had the keyboard before, which gets it back – `main.test.ts › runs a menu bar item on…`, `e2e/menu.spec.ts`
- Only visible, enabled leaf items run; unknown names and submenu paths list the choices instead – `main.test.ts`, `shared/names.test.ts`
- `menu:run` and `menu:bar-pick` take 1–8 non-empty names of at most 100 characters – `main.test.ts › rejects malformed paths`
- Items run against the page when there is one – `main.test.ts › runs an item as if clicked…`

## Dependencies
- Features: navigation (`onPageArea`, `pageAreaOf` from its `main.ts`); prompt calls this feature's bridge
- Electron: `Menu`, `MenuItem.click`; the menu itself is built by the app shell (`src/app/main/menu.ts`, ADR 0003)
- Stored data: –

## Security surface
- IPC: the chrome UI can run any visible, enabled application menu item – from the prompt or the bar. An open menu is an empty document without a preload that can't navigate. Web content: –

## Feature flags
| Flag | Default | Owner | Remove by |
|---|---|---|---|
| – | | | |

Spec: slate-compass-m5t2rw, paired-beacon-w8n3qk, standing-lintel-r5v8qk · ADRs: 0003, 0007, 0036, 0038, 0045
