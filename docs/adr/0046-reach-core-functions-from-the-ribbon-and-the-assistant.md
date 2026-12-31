# 0046. Reach core functions from the ribbon and the assistant

- Status: Accepted
- Date: 2026-12-31
- Features: agent, history, skills, viewer, menu
- Spec: twofold-reach-b6m3xs

## Context
Some functions could only be reached one way: zoom, viewer mode and bookmarks by keys, menu or command, but not by asking the assistant. Others went through the model although a button does them at once: going back took a model request. The owner wants page navigation out of the prompt, instant commands in an icon ribbon, and core functions reachable from both the ribbon and the assistant, now and in future.

## Options considered
1. **One assistant tool that runs any menu command** – parity without extra code, but it would also reach passwords, quitting and the debugger, and the model can't know what a command did.
2. **A tool for each core function, calling the function the ribbon calls** – each tool has its own arguments, result and approval. Costs a declaration per function, and parity depends on a rule.

## Decision
Option 2, with the rule in the root `CLAUDE.md`. The ribbon holds only commands that act at once, without a model or typed text; everything else is a skill. Exceptions, never offered to the assistant: back, forward, reload and stop (faster by button or key; macros may still contain them), passwords, and deleting history. Opening pages stays, for tasks that need it.

## Consequences
- `/back`, `/forward`, `/reload` and `/stop` are gone, and the assistant answers such a request with the key to press.
- Saved macros with these steps keep working.
- A new core function needs a ribbon command and a `ToolSpec` in the same PR; nothing checks this automatically.
- Theme, home page, a tab's look, muting and restoring closed tabs can't be asked for yet.
