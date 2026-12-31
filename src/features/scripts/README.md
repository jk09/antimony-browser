# scripts

Lets the assistant answer a request that needs computing or drawing ("a graph of the pages I visited this week, joined by site") with a small JavaScript program it writes, run on your real history, bookmarks, tabs or page in a sealed page that can't reach the internet, and shows the result in a tab.

## Entry points
- UI: `ui/ScriptLine.tsx` – `ScriptLine` over the page area (what was really read, **Show script**, **Refresh**) and `ScriptEnded` in the result's place once its process was ended; mounted in `App.tsx`
- IPC: `scripts:state|code|run-again` (UI → main), `scripts:state-changed` (main → UI) – `ipc.ts`
- Main: `register` in `main.ts` – gives the agent `run_script` (`provideScripts`); `registerScriptScheme`, called before the app is ready. `main/run.ts` – one run and its limits; `main/seal.ts` – the sealed page; `main/data.ts` – what a script may read, and the counts
- Main: `provideSavedScripts` and `savedScriptsChanged` – skills says which scripts are macros
- Shared: `shared/definition.ts` (what a script declares), `shared/requests.ts` (checks what the page asks for), `shared/document.ts` (the page's document, its content policy and `browser.*`), `shared/page-text.ts` (reads the shown page)

## Invariants
- Nothing leaves the sealed page: no request, socket, WebRTC packet or DNS lookup, no pop-up or navigation; no Node, bridge, `eval`, or storage left from an earlier run – `e2e/scripts.spec.ts › nothing gets out…`
- What the page hands back is untrusted: only known, declared, well-formed requests are answered, never further back than declared – `shared/scripts.test.ts`, `main/data.test.ts`
- Pages with password or card fields are never given out – `main/data.test.ts`, `../history/main/db.test.ts › what scripts read`
- The line counts what main handed out, whatever the result says – `ui/ScriptLine.test.tsx`, `e2e/scripts.spec.ts › a script reads the real history…`
- The model gets counts and, as untrusted text, an error, never the data – `../agent/main/agent.test.ts › scripts`
- A click opens one page, and only an address this run was given – `e2e/scripts.spec.ts › a script reads the real history…`
- A run is ended after 30 s without a first result, 5 s without an answer, or above 1 GB; at most 10 results are open – `e2e/scripts.spec.ts › a script that never ends…`
- Results are never stored nor in history or tab history. The tab of a script saved as a macro is: after a restart it runs again when it is chosen, unless it read a page – `../stacks/main.test.ts › the result of a script`, `e2e/scripts.spec.ts › a script saved as /name…`

## Dependencies
- Features: agent (`provideScripts`, `scriptRefusal`, tab list), history (`getHistoryReader`), stacks (`getScriptTabs`, `provideScriptWaker`), navigation (`onPageArea`), passwords (`filledPassword`)
- Electron: `protocol.handle`, `webRequest`, `setProxy`, `setWebRTCIPHandlingPolicy`, `executeJavaScript`, `app.getAppMetrics`
- Stored data: none of its own (macros: skills; a saved script's tab: stacks)

## Security surface
- IPC: the browser window's chrome UI reads the shown result's state and code and runs it again. Web content: code the model wrote runs in a `WebContentsView` with `secureWebPreferences`, no preload and an empty in-memory session of its own; main fetches its requests with `executeJavaScript`. It may read what the request declared, within the user's history and page access (ADR 0051). Which known page it opens after a click is the one thing it can signal.

## Feature flags
| Flag | Default | Owner | Remove by |
|---|---|---|---|
| – | | | |

Spec: sealed-atelier-n5q8vk · ADR: 0051
