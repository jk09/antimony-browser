# welcome

Walks new users through setup on a welcome page over the page area: asks whether the Claude Code CLI is installed (with install and login commands for their system if not), tests that it starts, is logged in and answers, lets them pick the model strength and a theme for their needs (appearance's picker), offers to import their Edge browsing data (import's step, a short text on exporting from Edge and on /import-edge, with a spinner while it runs), and explains the prompt and skills (with `/bookmark` and `/translate` as the examples). It opens on a profile's first launch and again with `/welcome` or File → Welcome, as a page of the System stack (stacks); closing it there or here finishes the setup, leaving it for another stack doesn't.

## Entry points
- UI: `ui/WelcomeView.tsx` (mounted next to the skills page in `App.tsx`) – seven steps (Claude Code CLI · Test · Model · Theme · Import · Prompt · Skills) with Back / Next; the Theme step shows the `themeStep` slot `App.tsx` fills with appearance's `ThemePicker`, the Import step the `importStep` slot filled with import's `ImportStep` (no slot, no step); both can be skipped; the page view is hidden while it shows; ×, Escape or Start browsing closes it
- IPC: `welcome:state|set-done|request-open` (UI → main), `welcome:open` (main → UI) – `ipc.ts`
- Main: `register` in `main.ts` – the done flag's store, File → Welcome

## Invariants
- Opens by itself only while the profile has no `done` flag; closing or finishing it sets the flag – `ui/WelcomeView.test.tsx › opens on the first launch only…`, `› closes with × or Escape…`, `main.test.ts`, `e2e/prompt.spec.ts › a fresh profile opens the welcome page…`
- The test runs only when the user reaches it or asks again, and shows each check with the CLI's message and a fix – `ui/WelcomeView.test.tsx › tests a working CLI…`, `› says what failed…`, `› shows the install steps…`
- The Theme step appears only with a slot, after Model, and Next skips it – `ui/WelcomeView.test.tsx › has a Theme step…`, `e2e/prompt.spec.ts › a fresh profile…`
- The Import step appears only with a slot, after Theme, never imports by itself and Next skips it – `ui/WelcomeView.test.tsx › has an Import step…`, `e2e/prompt.spec.ts › a fresh profile…`
- The Skills step explains the Script and AI tags the prompt shows (`src/shared/result-kind.ts`); its text is written out, so rename it along with them; so are the shortcuts and what it says of tabs, the page list (list or breadcrumbs) and adding the page with + in the prompt
- The Prompt step names Ctrl+Tab (stacks' overview), `/history-topics off` and what is never sent (history, ADR 0032); its text is written out, so change it along with them
- The model step changes the same setting as the prompt's picker – `ui/WelcomeView.test.tsx › picks the model strength`, `e2e/prompt.spec.ts › a fresh profile…`

## Dependencies
- Features: stacks (`openSystemPage`, through its bridge), appearance (its picker) and import (its chooser), both passed in by `App.tsx`; welcome imports none of their code, agent (`checkCli`, `settings`, `updateSettings` via `window.antimony.agent`; `claudeModels`, `CliCheck` from `ipc.ts`); prompt runs `/welcome`
- App: `createJsonStore` (`src/app/main/json-store.ts`), `ctx.fileMenu` (ADR 0003)
- Stored data: `userData/welcome.json` (`{ done }`)

## Security surface
- IPC: the browser window's chrome UI can read and set the done flag (a boolean), and every window's can ask main to open the page; the CLI test goes through the agent's `agent:check-cli`, which sends a fixed one-line request and no browsing data.
- Web content: –

## Feature flags
| Flag | Default | Owner | Remove by |
|---|---|---|---|
| – | | | |

Spec: first-light-w5k8rd, fitting-palette-t7q3mw, gentle-ferry-m3x7bq, tidy-compass-k7r2vb, twin-harbor-c4n8vy, even-focus-n4r7wd, slender-ribbon-u5k9wc, plain-compass-b7k2qd, tidy-annex-v5k8rd, lofty-gallery-m7r2xd, paired-beacon-w8n3qk, framed-basket-w4t9kc · ADRs: 0015, 0016, 0018, 0031, 0032, 0036
