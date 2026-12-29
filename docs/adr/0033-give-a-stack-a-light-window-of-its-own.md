# 0033. Give a stack a light window of its own

- Status: Accepted (the assistant, the prompt and passwords staying in the browser window, and the address bar, superseded by 0036)
- Date: 2026-12-29
- Features: stacks, navigation, history, appearance
- Spec: second-lantern-p5t9wd

## Context
Stacks should be visible side by side. So far there is one window: every feature registers its IPC once, and the assistant, history, passwords and the prompt act on "the active page". A second window needs its own chrome UI, which calls main through the same preload.

## Options considered
1. **A light window for one stack** – pages, address bar and page only. Main registers the few handlers it needs; everything else is refused there. The other features keep their one window and one active page.
2. **A full browser window each time** – most familiar, with an assistant per window, but nearly every feature has to keep its state per window, share its files between them and say which page it means.
3. **A plain window with only the page** – smallest, but without the tree a stack isn't a stack.

## Decision
Option 1. A handler answers only the window it was registered for (`createIpcHub`); `ctx.everyWindow` is for what all of them need (the theme). Navigation keeps a page area per window and moves a tab's `WebContentsView` between them, so pages aren't reloaded. The browser window stays the one that the app lives in: it is what "current" and "active" mean, and closing it closes the others.

## Consequences
- Two stacks can be used at once; the assistant, passwords and the browser's own pages work on the browser window only.
- What a second window may do is a short list in `stacks/main.ts`, not everything minus exceptions.
- History follows the window with the focus instead of the active tab.
- A full second window can still be built on this: features would move from `ipc` to a handler per window one by one.
