# skills

Runs `/name` commands that replay browser tool calls without the model: macros the assistant stores when asked in the prompt ("open a new tab and store it as /ns", with `{{parameters}}` and a hint for each; a macro can also be a script whose result opens in a tab, scripts) and the built-in `/bookmark [note]` (replays `add_bookmark`: bookmarks the page, or adds to its note), `/link-summaries` (replays the skill-only `summarize_links`: summaries of the pages the current page's text links to, listed in the conversation), `/translate [language]` (replays `translate_page`: a translation of the page, as a page after it), `/update` (replays `update_browser`: downloads a newer version of the browser, or restarts into it) and `/import-edge [file]` (imports an Edge export through the agent's `import_browsing_data`; without a path a file dialog opens); `/skills` opens a page listing every system command, built-in skill and macro with the steps it replays. Arguments are typed after the command, constants or `@stack` / `@tab/page` references (resolved to the page's URL by the prompt).

## Entry points
- IPC: `skills:list|delete|restore-previous|run|request-open` (UI → main), `skills:list-changed|open` (main → UI) – `ipc.ts`; there is no channel to create or change a macro
- UI: `ui/SkillsView.tsx` (mounted next to Recall in `App.tsx`) – the skills page, a page of the System stack (stacks) over the page area: a filter, System (prompt commands, built-in skills with their step, on a faintly tinted ground; each tagged Script or AI (`Skill.ai`: a step asks the model)) and Your macros (parameters with hints, numbered steps with `{{params}}` marked or what a script reads and its code, Delete, Previous version); × or Escape closes it
- Main: `register` in `main.ts` – macro store, `provideMacros` (the agent's `save_macro`, `list_macros`, `delete_macro`), `provideHelpTopics` (commands, built-in skills and macros for `/help`), argument binding, replay through the agent
- Shared: `shared/params.ts` (names, `{{params}}`, binding arguments), `shared/builtins.ts`

## Invariants
- Macros are created and changed only through the assistant's tools – `main.test.ts › lists the built-in skills and offers no way to save from the UI`
- Steps are replayable tools whose inputs pass the tool's schema; every `{{param}}` is declared and every param used; names can't shadow commands or built-ins – `main.test.ts › rejects invalid and reserved names…`
- A macro has steps or a script. What is typed reaches a script as strings in `params`, never as code – `main.test.ts › scripts`, `e2e/scripts.spec.ts › a script saved as /name…`
- Replacing a script keeps the version before it, which the skills page swaps back; the conversation says what the new one reads or may ask to change more – `main.test.ts › scripts`, `../agent/main/agent.test.ts › scripts`
- The skills page only reads, deletes and swaps back macros; built-ins have no Delete – `ui/SkillsView.test.tsx`
- Macros stored without `params` load with parameters from their steps and no hints – `main.test.ts › loads macros stored without params…`
- A stored macro whose name has become a built-in command (`help`) loads as `<name>-macro`; the others are unaffected – `main.test.ts › keeps a macro saved as /help…`
- The last parameter takes the rest of the line; missing arguments run nothing – `shared/params.test.ts`, `main.test.ts › runs a macro…`
- `/import-edge` takes the rest of the line as the path (spaces kept), or none (the import then opens a file dialog), and runs the one-step `import_browsing_data` replay with no approval, as it is the user's own command; `file` is an optional parameter (`[file]`, built-in skills only – a macro can't declare one) – `main.test.ts › runs /import-edge…`, `shared/params.test.ts › lets an optional parameter…`
- `/bookmark` takes the rest of the line as the note, or none – `main.test.ts › runs built-ins…`
- There are no skills for going back or forward, reloading and stopping (buttons and keys do that), but macros can have these steps (ADR 0046) – `main.test.ts › lists the built-in skills…`
- `/translate` takes the rest of the line as the language, or none – `main.test.ts › runs /translate…`
- `/update` is the one `update_browser` step – `main.test.ts › runs /update…`
- `/link-summaries` is the one `summarize_links` step – `main.test.ts › runs /link-summaries…`
- Replays make no model request (apart from `/link-summaries`' one summary request and `/translate`), need page access for page steps, ask one approval for any page actions, and stop at the first failing step – `../agent/main/agent.test.ts › Agent.replay`, `e2e/prompt.spec.ts`

## Dependencies
- Features: scripts (`parseScript`, `provideSavedScripts`), stacks (`openSystemPage`, through its bridge), navigation (`onPageArea`: a skill runs on the page of the window it was typed in), agent (`replay`, `checkStep`, `provideMacros`, `provideHelpTopics` from `main.ts`), prompt (`promptCommands` from `ipc.ts`: reserved names, the skills page's System list, the help)
- App: `createJsonStore` (`src/app/main/json-store.ts`), `src/shared/macro-args.ts` (the argument syntax: `parseArgs`, `paramLabel`, and `argumentHint` for the prompt's faint hint)
- Stored data: `userData/skills.json` (`{ skills: [{ name, description, params: [{ name, hint }], steps or script: { title, code, needs, changes? }, previous? }] }`)

## Security surface
- IPC: the chrome UI can list, delete and run macros, swap one with its previous version and ask main to open the skills page (no arguments); runs go through the agent's checks (page access, approval, sensitive fields).
- Agent: the model can save, list and delete macros; after reading page or history content in a run, saving or deleting needs approval (ADR 0013).
- Web content: a saved script runs only in scripts' sealed page (ADR 0051).

## Feature flags
| Flag | Default | Owner | Remove by |
|---|---|---|---|
| – | | | |

Spec: violet-harbinger-p7w3kd, still-meridian-r4v8nc, glass-meridian-f5y2nq, spoken-macro-m4q7zt, ember-console-k5w9tb, gentle-ferry-m3x7bq, tidy-compass-k7r2vb, open-manual-t4h8mz, even-focus-n4r7wd, plain-compass-b7k2qd, tidy-annex-v5k8rd, paired-beacon-w8n3qk, borrowed-tongue-r6k2wm, paper-twin-v4n8qs, sealed-atelier-n5q8vk, rising-tide-m4k7wq · ADRs: 0004, 0013, 0017, 0018, 0031, 0036, 0040, 0051, 0055
