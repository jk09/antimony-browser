# scripts

Lets the assistant answer a request that needs computing or drawing ("a graph of the pages I visited this week, joined by site") with a small JavaScript program it writes, run on your real history, bookmarks, tabs or page in a sealed page that can't reach the internet, and shows the result in a tab. A script can also change tabs and bookmarks or save a file, once you allow what it lists.

## Entry points
- UI: `ui/ScriptLine.tsx` – `ScriptLine` over the page area (what was really read, what it may ask for, **Show script**, **Refresh**, and the question with its list, **Allow** and **Don’t allow**) and `ScriptEnded` in the result's place once its process was ended; mounted in `App.tsx`
- IPC: `scripts:state|code|run-again|answer` (UI → main), `scripts:state-changed` (main → UI) – `ipc.ts`
- Main: `register` in `main.ts` – gives the agent `run_script` (`provideScripts`); `registerScriptScheme`, called before the app is ready. `main/run.ts` – one run and its limits; `main/seal.ts` – the sealed page; `main/data.ts` – what a script may read, and the counts; `main/changes.ts` – checks a list of changes against the open tabs, words it for the question and carries it out
- Main: `provideSavedScripts` and `savedScriptsChanged` – skills says which scripts are macros
- Shared: `shared/definition.ts` (what a script declares), `shared/requests.ts` (checks what the page asks for), `shared/changes.ts` (the list of `browser.change`), `shared/save-file.ts` (a file's name and content), `shared/document.ts` (the page's document, its content policy and `browser.*`), `shared/page-text.ts` (reads the shown page)

## Invariants
- Nothing leaves the sealed page: no request, socket, WebRTC packet or DNS lookup, no pop-up or navigation; no Node, bridge, `eval`, or storage left from an earlier run – `e2e/scripts.spec.ts › nothing gets out…`
- What the page hands back is untrusted: only known, declared, well-formed requests are answered, never further back than declared – `shared/scripts.test.ts`, `main/data.test.ts`
- Pages with password or card fields are never given out – `main/data.test.ts`, `../history/main/db.test.ts › what scripts read`
- The line counts what main handed out, whatever the result says – `ui/ScriptLine.test.tsx`, `e2e/scripts.spec.ts › a script reads the real history…`
- The model gets counts and, as untrusted text, an error, never the data – `../agent/main/agent.test.ts › scripts`
- A click opens one page without a question, and only an address this run was given; any other open is refused or, for a script that declared `open`, asked about with the whole address – `e2e/scripts.spec.ts › a script reads the real history…`, `› a script changes the browser only after…`
- Nothing is changed before **Allow**, which covers that one list; one bad or undeclared entry refuses the list; a tab that changed since the question is left alone and reported – `main/changes.test.ts`, `shared/changes.test.ts`, `e2e/scripts.spec.ts › a script changes the browser only after…`
- One question at a time; after a no, the script can ask again only once the user has clicked or typed in the result. **Allow** works only after the question has been shown for a moment. Closing the tab is a no – `ui/ScriptLine.test.tsx`, the same end-to-end test
- Files are text, Markdown, JSON, CSV without formulas, or PNG, up to 10 MB, never HTML or SVG; the save dialog opens only right after a click in the result – `shared/changes.test.ts`, the same end-to-end test
- Deleting history, passwords, settings and acting in web pages can't be asked for (`changeKinds`)
- A run is ended after 30 s without a first result, 5 s without an answer, or above 1 GB; at most 10 results are open – `e2e/scripts.spec.ts › a script that never ends…`
- Results are never stored nor in history or tab history. The tab of a script saved as a macro is: after a restart it runs again when it is chosen, unless it read a page – `../stacks/main.test.ts › the result of a script`, `e2e/scripts.spec.ts › a script saved as /name…`

## Dependencies
- Features: agent (`provideScripts`, `scriptRefusal`, `stacksOf` for reading and changing tabs, `bookmarks`), history (`getHistoryReader`), stacks (`getScriptTabs`, `provideScriptWaker`), navigation (`onPageArea`), passwords (`filledPassword`)
- Electron: `protocol.handle`, `webRequest`, `setProxy`, `setWebRTCIPHandlingPolicy`, `executeJavaScript`, `app.getAppMetrics`, `dialog.showSaveDialog`
- Stored data: none of its own (macros: skills; a saved script's tab: stacks)

## Security surface
- IPC: the browser window's chrome UI reads the shown result's state and code, runs it again and answers its question. Web content: code the model wrote runs in a `WebContentsView` with `secureWebPreferences`, no preload and an empty in-memory session of its own; main fetches its requests with `executeJavaScript`. It may read what the request declared, within the user's history and page access (ADR 0051). What it can signal is which known page it opens after a click, and what the user allows. Files: written only where the user picks in the system's dialog.

## Feature flags
| Flag | Default | Owner | Remove by |
|---|---|---|---|
| – | | | |

Spec: sealed-atelier-n5q8vk · ADR: 0051
