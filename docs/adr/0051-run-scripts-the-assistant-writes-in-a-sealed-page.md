# 0051. Run scripts the assistant writes in a sealed page

- Status: Proposed
- Date: 2026-12-31
- Features: scripts, agent, skills, history, stacks, navigation
- Spec: sealed-atelier-n5q8vk

## Context
Macros are lists of tool calls (ADR 0013), so nothing can loop, compute or draw. The owner wants scripts written by the assistant to work on history and tabs, in place of browser plugins. ADR 0013 turned model-written JavaScript down because the model may have read prompt-injected pages, and because an interpreter package and a permission model would be needed. A script that holds private data and reads strangers' text must have no way to send anything out.

## Options considered
1. **A sealed Chromium page per run** – own process, empty session, no network; can draw; no new package. The seal is made of several settings that must be tested, as DNS prefetching shows.
2. **A JavaScript interpreter in WebAssembly (QuickJS)** – no network by construction, but a shipped package, and its results would still need a page to be shown in.
3. **Node's `vm`** – its documentation says it is not a security mechanism.
4. **Python or a shell on the user's computer** – reaches every file, and must be installed.
5. **A sandboxed frame in the chrome UI** – too close to the part that holds the bridge.

## Decision
Option 1. Main fetches the script's requests with `executeJavaScript` and answers them, so the page gets no preload and no IPC. Scripts declare what they read and change. Reading and drawing need no approval, as nothing leaves the page; every change does, as one list, except opening an address the script was given after the user's click. The model gets counts and errors, not data.

This replaces ADR 0013 where it rules out JavaScript macros. Its other rules stay: only the assistant creates macros, and saving after reading a page or history asks first. The model's code still never runs in a web page, the main process or the chrome UI.

## Consequences
- `skills.json` holds code. It runs only in a sealed page, also when started by `/name`.
- Tabs can show something other than a web address.
- The seal needs an end-to-end test that lists every way out, repeated with each Electron upgrade.
- Scripts can't load libraries from the internet; a chart library would have to ship and needs its own ADR.
- Internet access for scripts would need a new ADR.
