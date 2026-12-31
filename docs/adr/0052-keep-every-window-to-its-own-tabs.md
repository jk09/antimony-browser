# 0052. Keep every window to its own tabs

- Status: Proposed
- Date: 2026-12-31
- Features: stacks, navigation
- Spec: separate-lanes-r6d3kv

## Context
Since Ctrl/Cmd+N opens a window with a new tab, a stack's own window is used like any browser window. ADR 0036 kept the overview, new stacks and links that open a new tab in the browser window. So Ctrl+Tab in a new window opened the overview in another one, and a search result opened over the page shown there. The owner reported both as faults.

## Options considered
1. **Do it in the window it was asked in** – every window gets the overview; new stacks and links' stacks show where they came from.
2. **Keep one overview, but show the chosen stack in the window that asked** – less code, but the window in front still changes.
3. **Make all windows equal** – no browser window any more. The browser's own pages, scripts' results and quitting depend on it; too much for this fault.

## Decision
Option 1. It supersedes ADR 0036 where that keeps the overview, new stacks and links' new tabs in the browser window.

- Navigation shows a page's new tab in the window of the page that opened it.
- `StackOverview` is mounted in every window. What it changes for all windows (order, names, looks, folders) is on `ctx.everyWindow`; what it does to a window (switch, new, close, cover the page) is answered per window.
- A stack shows in one window at a time. Chosen in another window's overview, its window comes to the front; the card says "In another window".
- A window remembers the stacks it showed. When the one it shows closes, it goes back to the last one that is free, and closes only without one.

## Consequences
- Every chrome UI window may now close, reorder, rename and group any stack, which only the browser window could. All of them load the same bundled document with the same lock-down; web content still gets nothing.
- The browser's own pages (history, skills…) and scripts' results stay in the browser window.
