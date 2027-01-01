# update

Tells you in the ribbon when there is a newer version of Antimony, and downloads and installs it on a click, with `/update` or when you ask the assistant; only in the browser installed on Windows.

## Entry points
- IPC: `update:state` (UI → main), `update:run` (UI → main: download, or restart once that is done), `update:state-changed` (main → UI) – `ipc.ts`
- Main: `register` in `main.ts` – a check 10 seconds after the start and every 4 hours, the menu item Check for Updates, `provideUpdater` for the assistant's `update_browser` and the skill `/update`
- Main: `main/updater.ts` (what state follows which, without Electron), `main/engine.ts` (electron-updater; loaded only where it is used)
- UI: none of its own – the ribbon draws the button (`menu/ui/update-button.ts`)
- Releases: `.github/workflows/release.yml` on `v*` tags, `electron-builder.yml`; `scripts/test-update.mjs` installs and updates the browser on a Windows runner

## Invariants
- Nothing is downloaded before the user asks; a downloaded version is installed by a restart or when the browser is closed – `main/updater.test.ts › shows a newer version and downloads nothing…`, `› downloads on the first update…`
- Regular checks show only a newer version; their failures stay silent – `main/updater.test.ts › says nothing about a regular check…`
- The ribbon, `/update` and the assistant do the same – `main.test.ts › does the same for the ribbon…`
- Nothing is checked or shown on macOS, Linux or in a source checkout, and `/update` says why – `main.test.ts › does nothing outside…`
- An installed older version becomes the released one – `scripts/test-update.mjs`

## Dependencies
- Features: agent (`provideUpdater`), menu (shows the state)
- Electron: `app`; npm: `electron-updater` (bundled, ADR 0055)
- Stored data: `%LOCALAPPDATA%\antimony-browser-updater` (the downloaded installer), `userData/.updaterId` (made by electron-updater, never sent)

## Security surface
- IPC: the chrome UI of every window can start the update (no arguments).
- Main: downloads an installer from the releases of `jk09/antimony-browser` over HTTPS, checks the SHA-512 the release names and runs it as the user. It is unsigned: whoever can publish releases there can update every browser (ADR 0055).
- Web content: –

## Feature flags
| Flag | Default | Owner | Remove by |
|---|---|---|---|
| – | | | |

Spec: rising-tide-m4k7wq · ADRs: 0020, 0055
