# Feature slices

One folder per feature (`kebab-case`), all processes together:

| File | Process | Contains |
|---|---|---|
| `ipc.ts` | shared | Channel names, payload types, the bridge interface (`<Feature>Api`). No runtime imports. |
| `main.ts` | main | `export function register(ctx: MainContext)`: IPC handlers, views, session hooks. |
| `preload.ts` | preload | `export const <feature>Bridge: <Feature>Api`, thin `ipcRenderer` wrappers only. |
| `shared/` | any | Optional. Pure code both main and UI use (parsing, validation). No electron, Node or React imports. |
| `ui/` | renderer | React components and hooks; call `window.antimony.<feature>`. |
| `*.test.ts(x)` | – | Unit tests next to the code; UI tests start with `// @vitest-environment jsdom`. |

- Register a new feature in four places, one line each: `src/app/main/features.ts`, `src/shared/api.ts`, `src/app/preload/index.ts`, and where its UI mounts in `src/app/renderer/App.tsx`.
- Channel names: `<feature>:<verb>` (`navigation:go`); main → UI events: `<feature>:<noun>-changed`.
- Application menu items: push onto `ctx.fileMenu` in `register` (ADR 0003); never call `Menu.setApplicationMenu`. Give the item an `id` and put that in a ribbon folder (`menu/shared/ribbon.ts`), or it shows under More.
- Every window has a chrome UI and an assistant (ADR 0036). `ctx.ipc` is the browser window's only; register what is about a window's page per window with navigation's `onPageArea`, and what is the same everywhere (settings, lists) on `ctx.everyWindow`.
- To follow every web page use `onWebPage` (`src/app/main/web-pages.ts`): the first tab opens before the features after `stacks` are registered, so `web-contents-created` alone misses it.
- ESLint enforces the process boundaries; don't disable those rules.
- Another feature's code may be used only through its `ipc.ts` types or functions exported from its `main.ts`; list it under Dependencies in the README.
- A page of the browser's own (over the page area) belongs in the System stack: add its id to `systemPageIds` (`stacks/ipc.ts`) and title and command to `stacks/shared/system.ts`, follow it with `followSystemPage` (`src/shared/system-page.ts`), and render a `section` with class `system-page` and `hidden={!page.shown}`.
