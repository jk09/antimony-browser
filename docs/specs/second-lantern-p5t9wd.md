# Feature Specification: A stack in a window of its own

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Open a stack in a new window |
| **Spec ID** | second-lantern-p5t9wd |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-29 17:36 +00:00 |
| **Last updated** | 2026-12-29 17:55 +00:00 |
| **Affected features** | stacks, navigation, history, appearance |
| **Target release** | 0.1.0 |
| **Related links** | [ADR 0033](../adr/0033-give-a-stack-a-light-window-of-its-own.md), [lofty-gallery-m7r2xd](./lofty-gallery-m7r2xd.md) (the overview) |

## 2. Summary

- **Problem statement:** Only one stack can be seen at a time.
- **Desired outcome:** A stack can be moved to a window of its own, beside the browser window or on another screen.

## 3. Background and Context

- **Current behavior:** One window. Every feature registers its IPC once, for that window.
- **Motivation:** The request: "allow to open tab stack in a new window".

## 4. Goals

- Goal 1: Two or more stacks visible and usable at once.
- Goal 2: Moving a stack never reloads or loses its pages.

## 5. Non-Goals

- The assistant, the overview, the browser's own pages and password filling in the new window; they stay in the browser window.
- Several stacks in one extra window, or the same stack in two.
- Restoring the extra windows after a restart.
- Moving a stack to a window with an assistant tool.

## 6. User Stories

- As a user, I want one stack beside another, so that I can read in one and write in the other.

## 7. Functional Requirements

1. A stack opens in a new window from the button over the tab list (the current stack), its card in the overview (button, Shift+Enter, Shift+click) and File → Open Stack in New Window, which `/menu` reaches too. Not while the assistant runs, and not a stack without a page or the System stack.
2. The window shows the stack's pages, the address bar and the page, as it was: not reloaded, with its scroll position and sound.
3. The browser window goes on to the stack used before, or a new one if there is none.
4. In the window, the tree, search, reload, mute, closing pages with Undo, the address bar and Ctrl/Cmd+R, T, W, E and B act on its stack. Ctrl/Cmd+N, Ctrl+Tab and the prompt's shortcuts go to the browser window.
5. The stack stays in the overview, marked "Own window". Choosing it, or one of its pages, there or with `@name`, brings its window to the front.
6. Closing the window puts the stack back among the others with its page still open. A button in the window moves it back and shows it. Closing the stack's first page closes stack and window; Undo is then in the browser window.
7. A link that opens a new tab makes a new stack in the browser window, as elsewhere.
8. When the assistant switches to the stack, it comes back to the browser window, as that is where the assistant acts.
9. Closing the browser window closes the others. After a restart every stack is in the browser window.

## 8. Non-Functional Requirements

- Security: the window's chrome UI is locked down like the browser window's. Main answers it only on the channels registered for it, for its own stack.
- Privacy: pages visited there are recorded in history like all others; dwell time follows the window with the focus.
- Accessibility: usable with the keyboard; the window's title names page and stack.
- Platforms: the same everywhere.

## 9. UX / UI Notes

- Edge cases: the only stack moves out (a new one opens at the home page); the stack was never opened since the start (its page loads); clearing all history keeps the page a window shows, as it does the current one.

## 10. Technical Notes

- Proposed approach: ADR 0033. Navigation keeps one page area per window; a tab's view moves between them.
- Process split: `stacks:open-window` (UI → main), `stacks:to-main-window` (the window's UI → main); `src/app/renderer/StackWindow.tsx`.
- Dependencies: Electron moves a `WebContentsView` between windows.

## 11. Acceptance Criteria

- [x] A stack opens in a new window by button, overview and menu, without reloading its page.
- [x] The browser window shows another stack, and each window navigates on its own.
- [x] Closing the window or moving the stack back keeps its pages.
- [x] The window can't call what isn't registered for it.
- [x] Pages visited in the window are in history.
- [x] Closing the browser window quits.

## 12. Testing / Verification

- Automated test coverage: `stacks/main.test.ts › a stack in a window of its own`, `navigation/main.test.ts › another window`, `history/main.test.ts › records the page of the window…`, `app/main/ipc.test.ts`, `StackWindow.test.tsx`, `TabList.test.tsx`, `StackOverview.test.tsx`, `e2e/stacks.spec.ts › a stack opens in a window…`, `› closing the browser window…`.
- Manual test plan: Windows and macOS, where windows take the focus differently; several screens; a playing video.
- Regression considerations: IPC sender checks, history's active tab, Ctrl+Tab order, Undo.

## 13. Rollout / Follow-up

- Follow-up work: the assistant in the window, passwords there, restoring windows after a restart, if wanted.

## 14. Changes during implementation

- The owner was away, so the light window was started before the spec was approved; the pull request is where to approve or change it.
