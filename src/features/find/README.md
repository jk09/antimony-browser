# find

Finds text in the open page: Ctrl/Cmd+F opens a bar under the page that marks every match, counts them and steps through them.

## Entry points
- UI: `ui/FindBar.tsx` – mounted under `PageArea` in `App.tsx` and `StackWindow.tsx`, shown only while finding; Enter / Shift+Enter step, Escape closes; keeps the last text until the browser closes
- IPC: `find:search|step|close` (UI → main), `find:open|closed|result-changed` (main → UI) – `ipc.ts`, registered for each window
- Main: `register` in `main.ts` – one finder per window (navigation's `onPageArea`), File → Find in Page…, and the keys, caught before the page sees them (`shared/keys.ts`): Ctrl/Cmd+F opens, F3 and Ctrl/Cmd+G step (Shift: back), or open the bar when nothing is searched for

## Invariants
- The bar searches the page it was opened for and closes when that page loads another document or leaves the window; opened while a page loads, it waits for that page and searches it – `main.test.ts › closes when the page…`, `› stays open for the page that was loading…`, `e2e/find.spec.ts`
- Each window searches its own page – `main.test.ts › searches each window…`, `e2e/find.spec.ts › a stack’s own window…`
- Opens only over a page in view – `main.test.ts › does not open without a page in view`
- Only the answer to the last request is shown, and "No matches" only once Chromium has finished – `main.test.ts › reports the count…`
- Closing removes the marks, keeps the match selected and gives the page the keyboard and its size back – `main.test.ts › removes the marks…`, `e2e/find.spec.ts`

## Dependencies
- Features: navigation (`onPageArea` from its `main.ts`)
- Electron: `findInPage`, `stopFindInPage`, `found-in-page`, `before-input-event`
- Stored data: –

## Security surface
- IPC: the chrome UI can search the shown page for a text of up to 1000 characters; it gets back only the counts. Web content: –

## Feature flags
| Flag | Default | Owner | Remove by |
|---|---|---|---|
| – | | | |

Specs: hidden-needle-r3v7kp
