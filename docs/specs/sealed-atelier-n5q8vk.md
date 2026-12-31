# Feature Specification: Scripts the assistant writes, run in a sealed page

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Scripts the assistant writes, run in a sealed page |
| **Spec ID** | sealed-atelier-n5q8vk |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-31 18:45 +00:00 |
| **Last updated** | 2026-12-31 21:20 +00:00 |
| **Affected features** | scripts (new), agent, skills, history, stacks, navigation |
| **Target release** | |
| **Related links** | [ADR 0051](../adr/0051-run-scripts-the-assistant-writes-in-a-sealed-page.md) (replaces part of [ADR 0013](../adr/0013-create-macros-only-through-the-assistant-as-tool-call-scripts.md)); [proposal](https://claude.ai/artifact/AtgPKoZUmhoDtNe48vaqwY) |

## 2. Summary

- **Problem statement:** The assistant can only call the browser's fixed tools. Asked for a graph of the past week's pages, it wrote Python it couldn't run, tried addresses tabs refuse, and drew made-up sites.
- **Desired outcome:** The assistant writes a small JavaScript program that runs in a sealed page inside Antimony, on real browser data, shows its result in a tab and can change the browser once the user allows it. Saved, it is a `/name` like a macro. This covers what many browser plugins do.

## 3. Background and Context

- **Current behavior:** Macros replay up to 50 tool calls, without loops, conditions or reading values (ADR 0013). `search_history` returns up to 20 matching pages and can't list a period. Tabs open http(s) addresses only.
- **Motivation:** The request: "suggest how to run AI generated scripts using browser data (such as the history, the list of open pages etc) in a safe (sandboxed) way to achieve an arbitrary operation with the browser, replacing browser plugins. Expand upon the existing work with saving scripts as skills". Of the scopes proposed, the owner chose reading and showing **and** changing the browser for the first version.
- **Prototype (Electron 44.5.1, Linux, without the operating system's sandbox):** 17 ways to reach a test server all worked from an ordinary page and none from the sealed one. `<link rel="dns-prefetch">` still caused a DNS lookup until the page was started with `--blink-settings=dnsPrefetchingEnabled=false`; neither the `X-DNS-Prefetch-Control` header nor offline emulation stopped it.

## 4. Goals

- Goal 1: A request that needs computing or drawing is answered with a script run on the user's real data.
- Goal 2: Nothing a script reads leaves the computer unless the user approves it, also when a web page's text influenced the script.
- Goal 3: A script changes the browser only through a list the user allows.
- Goal 4: A script is saved, given parameters, changed and deleted like a macro.
- Goal 5: The user can tell real data from invented data.

## 5. Non-Goals

- Changing web pages, and running by itself on a site or at a time (a later spec).
- Internet access for scripts, and libraries loaded from the internet. No npm package is added; scripts draw with HTML, SVG and canvas.
- Running the model's code in a web page, in the main process or in the chrome UI: still never.
- Python, PowerShell or anything else outside Antimony; Chrome extensions.
- Letting the assistant read a script's result. Questions about history go through `search_history` as before.
- A code editor. The user asks the assistant for changes, as for macros.

## 6. User Stories

- As a user, I want to ask for a graph of the pages I visited in the past week, joined when they are from the same site, and see it in a tab.
- As a user, I want to click a page in that graph and have it open.
- As a user, I want to say "save it as /site-graph with the number of days" and type `/site-graph 30` later.
- As a user, I want to ask for a script that finds duplicate tabs, see which ones it would close, and allow or refuse that.

## 7. Functional Requirements

### Running

1. The tool `run_script { title, code, needs, changes, args? }` runs a script. `needs` names what it reads: `history:<days>` (1–366, or `history:all`), `bookmarks`, `tabs`, `page`. `changes` names what it may ask to change: `open`, `group`, `rename`, `move`, `close`, `bookmark`, `save-file`. Code is at most 50,000 characters.
2. `history`, `bookmarks` and `tabs` need history access; `page` needs page access. Without it the tool fails with the way to turn it on, and nothing runs. Reading needs no approval.
3. The script runs in a sealed page (section 8) and gets one global, `browser`, whose functions return promises, and `params`:

   | Function | Gives |
   | --- | --- |
   | `browser.history.visits({ days })` or `({ from, to })` | `{ url, title, site, at, dwellMs, from }` per visit, newest first, up to 50,000 |
   | `browser.bookmarks.list()` | `{ url, title, note, at }` |
   | `browser.tabs.list()` | Tabs with name, folder and pages (`url`, `title`, `ref`, `depth`, `active`) |
   | `browser.page.read()` | Address, title, visible text and links of the page shown when the script started |
   | `browser.tabs.open(url)` | Opens a page, see 7 |
   | `browser.change(list)` | Asks for changes, see 8 |
   | `browser.files.save({ name, … })` | Saves a file, see 10 |

4. A call that isn't declared, has wrong arguments or asks for more days than declared is refused with an error the script can catch. Pages with password or card fields (`sensitive`) and what lies behind passwords and cookies are never given out.
5. The result opens in a tab of its own, named after `title`. Above it Antimony shows a line that the script can neither write nor cover: what was read ("Made from 612 visits, 24–31 December" or "Uses no browsing data") and what it may change. **Show script** there shows the code.
6. The assistant gets back whether it worked, how many records of each kind were read and, for an error, its text (at most 500 characters) as untrusted content. After an error text, leaving the site and saving macros need approval in that run, as after reading a page.

### Changing the browser

7. `browser.tabs.open(url)` opens a page without asking if the address is exactly one Antimony gave this run and the user clicked or pressed a key in the result within the last second; each click opens one page. A click on a plain link counts the same. Every other case is asked about, with the whole address.
8. `browser.change([{ do, … }])` asks for a list of at most 200 changes in one question: `open` (at most 20), `group`, `rename`, `move`, `close` (a tab or a page), `bookmark`. Every entry is checked first; one bad entry refuses the list. The changes run in order through the functions the assistant's tools use, and the script learns the outcome of each.
9. The question appears in the line above the result: "This script wants to close 4 tabs", with **Show list**, **Allow** and **Don't allow**. The list names every tab, page and address in full. Allowing covers that list only; there is no "always allow". A page or tab that changed since then is skipped and reported.
10. `browser.files.save` takes text (`.txt`, `.md`, `.json`), rows (`.csv`) or a PNG picture, up to 10 MB, and opens the system's save dialog. HTML and SVG are refused, because opened in another browser they could run a script without the seal. CSV cells that a spreadsheet would take for a formula are written as text.
11. Deleting history, passwords, settings, importing, and clicking or typing in web pages can't be asked for.

### Saving

12. `save_macro` takes either `steps` (as today) or `script: { title, code, needs, changes }`. Its parameters reach the script as strings in `params` and are never put into the code. Names, hints, `@` references, `/skills`, `/help`, the list in `<browser_state>` and the approval after reading a page or history work as for other macros.
13. `/name args` runs the saved script without the model, in the tab where it is already open or in a new one. Changes are asked about on every run.
14. Saving over a script keeps the version before it, which `/skills` can bring back. If the new one needs or changes more, the conversation says what was added.
15. `/skills` shows for each script what it reads, what it may change and its code, marked Script.
16. After a restart, a tab showing a saved script runs it again when it is first shown. A tab of a script that wasn't saved is gone. Results are neither stored nor recorded in history or tab history.

### The assistant

17. The system prompt says when to write a script, the functions above, never to fill in invented data, and to name `/history-map` when the history map already answers the request.
18. A script page is not a web page for the assistant: page tools say so and do nothing there.

## 8. Non-Functional Requirements

- **Security, the seal.** Each run has a `WebContentsView` with `secureWebPreferences`, no preload and a new in-memory session, so a process, cookies and storage of its own. All of these hold together:
  - Content security policy: nothing by default; inline script and style, `data:` and `blob:` pictures; no forms, frames, workers or `eval`.
  - Every request but the page's own document is cancelled; the session's proxy leads nowhere, without exceptions for local addresses; WebRTC may not use UDP outside the proxy.
  - DNS prefetching is off (`--blink-settings=dnsPrefetchingEnabled=false` for this page only).
  - Pop-ups, navigation, downloads, dialogs and every permission are refused.
- **Security, the way in.** Main fetches the script's requests with `executeJavaScript` and answers the same way. The page has no IPC. Whatever comes back is untrusted and validated, as IPC arguments are.
- **Reliability:** Another process means a stuck script doesn't stop the browser. It is ended after 30 seconds without finishing its first drawing, after 5 seconds without a sign of life, above 1 GB of memory, and when its tab closes; the tab then says why and offers **Run again**. At most 10 script pages are open.
- **Performance:** 20,000 visits reach the script in under a second.
- **Privacy:** The code goes to the model, the data doesn't. Titles and addresses are untrusted text to the script too: a title with HTML in it can at worst spoil its own result.
- **Remaining risk:** A script can signal something by which known pages it opens or which changes it asks for; the questions guard that. A flaw in Chromium's sandbox would open the seal, as for any web page.
- **Accessibility:** The line and its question work from the keyboard and are announced; the assistant is told to give drawings a text alternative.
- **Platforms:** Windows, macOS, Linux alike; the seal is tested in CI on each platform it runs on, and by hand on Windows.

## 9. UX / UI Notes

- **User flow:** "show a graph of the pages I visited in the past week, joined when they are from the same site" → the conversation shows "Run script: Pages of the past week" → a tab opens with the line and the graph → a click on a page opens it in a new tab.
- **Visual considerations:** One line of fixed height above the result, in the chrome UI's colours. The list of changes opens over the page in a view of its own (ADR 0038). The page gets the theme's colours as CSS variables, so results fit light and dark.
- **Edge cases:** No visits in the period: the line says "Made from 0 visits". More than 50,000: the line says that the oldest are missing. The tab is closed while a question is open: refused.

## 10. Technical Notes

- **Proposed approach:** A new feature folder `scripts` owns the sealed page, the functions, the checks, the question and the limits. Agent gets a port (`provideScripts`) for `run_script`, with a new tool kind `script`; skills stores scripts and runs them through the same port.
- **Process split:** Main runs everything with privileges. The chrome UI draws the line and the question over the `scripts:*` channels: `state`, `code`, `answer`, `run-again` (UI → main) and `state-changed` (main → UI).
- **Navigation and stacks:** Navigation's `TabControls` gets a way to show a view another feature made in a tab. Stacks keeps such a tab with the script's name and arguments in place of an address; it has one page, no icon from a site, and isn't archived.
- **History:** Exports a read-only query for visits in a period and one for bookmarks, both without sensitive pages.
- **Dependencies:** Electron `session`, `protocol.handle`, `webRequest`, `setProxy`, `setWebRTCIPHandlingPolicy`, `app.getAppMetrics`. No npm package.
- **Risks / unknowns:** Tabs assume web addresses in many places (stored state, search, archive); this is the largest part of the work. How well the models write such scripts is only known from trying them; e2e uses a fake model.
- **Order:** the seal with its tests, reading and showing, saving, then changes. Each can be a pull request.

## 11. Acceptance Criteria

- [x] From the sealed page none of these reaches a test server or causes a DNS lookup: fetch, XHR, image, style, script, WebSocket, beacon, EventSource, frame, `srcdoc` frame, prefetch, preconnect, dns-prefetch, WebRTC over UDP and TCP, worker, pop-up, form, navigation. The same test shows that they do from an ordinary page.
- [x] The sealed page has no Node, bridge, cookies, storage left from an earlier run, or `eval`.
- [x] A script gets the visits of the period it declared, and none of sensitive pages; an undeclared call, or one for more days, is refused.
- [x] With history access off nothing is read and the assistant is told how to turn it on.
- [x] The line above a result states what was really read, also when the script shows invented data.
- [x] The model receives counts and errors, never titles, addresses or notes from a successful run.
- [x] A click in the result opens a page Antimony gave out; an unknown address, or an open without a click, asks first.
- [x] A list of changes runs only after **Allow**, entry by entry; refused, or with a bad entry, nothing changes.
- [x] HTML and SVG files can't be saved.
- [x] `save_macro` stores a script with parameters; `/name args` runs it without a model request; an argument with quotes or code in it stays a plain string.
- [x] Macros saved before still load and run.
- [x] An endless loop and a script that fills the memory are ended while the browser stays usable.
- [x] After a restart a saved script's tab runs again; results are in neither history nor tab history.

## 12. Testing / Verification

- **Manual test plan (Windows, a real model):** the graph request above; save it as `/site-graph <days>`; `/site-graph 30`; "close my duplicate tabs with a script", refused and allowed; the seal's test page.
- **Automated test coverage:** Unit: declarations, argument checks, the list of changes, limits, macro storage, tool rules. End to end: the seal against a local server and Chromium's network log, a run by the fake model, a click, a question, a restart.
- **Regression considerations:** Existing macros, tabs' restore and search, agent approvals, `close_tab`.

## 13. Rollout / Follow-up

- **Rollout plan:** Unflagged, once all criteria hold. The security surface goes into the READMEs and `docs/architecture.md`.
- **Follow-up work:** Changes to web pages through fixed code; triggers. Internet access for scripts isn't planned.

## 14. Changes during implementation

- Built in parts, one pull request each: (1) the seal, reading and showing, opening known pages by a click; (2) saving; (3) changes, including the question for unknown addresses, which were refused until then.
- `needs` is one comma-separated string, as tool arguments have no lists of words. `changes` and `args` come with parts 2 and 3.
- A click on an address the run was given needs no declaration.
- **Show script** opens under the line and pushes the result down instead of covering it, so nothing of the chrome UI lies over a script's page.
- The line says "Made by AI" and "From 612 visits in your history", and its button **Refresh**, after a test with a first-time user; `/help graph` explains how to ask.
- A result's tab stays in the browser window: it can't move to a window of its own. Every window's overview lists it (ADR 0052); chosen in another window, it brings the browser window to the front.
- Refresh of a script that read a page uses the text read at the first run, as another page may be shown by then.
- `preconnect` isn't compared with an ordinary page: Electron never acts on that hint. The seal's test still checks that no lookup comes from it.
- The end-to-end test ends an endless loop and a script that fills the memory.
- `args` is an object of strings, so the assistant can try a script before saving it with parameters. A parameter's name has to occur in the code, or saving is refused.
- After a restart the browser shows the last tab with pages, not a script's; a saved script runs when its tab is chosen. A script that read a page has no tab then, as that page isn't there. If it can't run (macro deleted, history access off) a message says why.
- `list_macros` leaves out the code of scripts unless one is asked for by name, to keep the answer short.
- The question is part of the line, with its list open from the start, and pushes the result down; there is no view of its own over the page.
- An address without a click, or one the script made, is asked about only if the script declared `open`; else it is refused.
- The save dialog opens only right after a click or key press in the result, so it never appears by itself. The user picking a place is the approval; there is no other question.
- After a refusal the script can ask again only once the user has clicked or typed in the result.
- The assistant is told that the script is asking and for what, not what the user answered.
- After a test with a first-time user the list names the page each tab shows with its address, says how to bring closed tabs back, and `/help tidy` explains how to ask.
