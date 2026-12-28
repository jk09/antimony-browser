# Feature Specification: The browser's own pages in a stack of their own

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | History, skills, passwords and the browser's other pages open in a System stack |
| **Spec ID** | tidy-annex-v5k8rd |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-28 19:15 +00:00 |
| **Last updated** | 2026-12-28 19:15 +00:00 |
| **Affected features** | stacks, history, skills, passwords, welcome, appearance, prompt, navigation, agent |
| **Target release** | 0.1.0 |
| **Related links** | [ADR 0031](../adr/0031-show-the-browsers-own-pages-in-a-stack-of-their-own.md), [mosaic-shelf-t6w2np](./mosaic-shelf-t6w2np.md) |

## 2. Summary

- **Problem statement:** The history page stays open when another tab of the stack is clicked, so the tab's page isn't shown.
- **Desired outcome:** Choosing a tab always shows its page. The browser's own pages are tabs of a special stack.

## 3. Background and Context

- **Current behavior:** Each own page is an overlay that closes on some events (another address shown, a run) and not on others (a click on the tab already current).
- **Motivation:** The request: "I want to always display the tab page in the viewer, so create a separate special stack for system pages (history, config etc) and display the pages there, with standard rules for tab switch and search".

## 4. Goals

- Goal 1: A chosen tab's page is always shown.
- Goal 2: The browser's own pages are switched, searched and closed like tabs.

## 5. Non-Goals

- Addresses for the pages, or bringing them back after a restart.
- Access to them for the assistant.

## 6. User Stories

- As a user, I want to go from history to a tab and back, so that my search is still there.

## 7. Functional Requirements

1. History, stack history, Recall, history map, skills, passwords, theme and welcome open as pages of the stack **system**, one page each, however often they are asked for.
2. The stack is on top of the list while a page is open, with a gear, and can't be renamed, recoloured or moved.
3. A click on a stack or page, Ctrl+Tab, `@system`, and both search boxes work in it as in other stacks. Pages are found by title and command.
4. A stack, a page, a new stack, a typed address, back, reload or a run of the assistant shows the web page; the browser's pages stay open with their contents.
5. ×, Ctrl/Cmd+W, Delete and Escape close a page; the one shown before is next, and after the last one the web page.
6. History fills the page area instead of covering the conversation. The note for the current page (Ctrl/Cmd+D, `/note`) is written in the assistant panel with the page in view.

## 8. Non-Functional Requirements

- Performance: a hidden page stays mounted; showing it loads nothing again.
- Reliability: a web page that redirects or refreshes behind an own page doesn't take its place.
- Security: three IPC channels with checked page ids; web content gets nothing new.
- Privacy: a revealed password is dropped when its page is left; nothing is stored.
- Accessibility: the shown page takes the keyboard, unless a command with a search was typed in the prompt.
- Platforms: no differences.

## 9. UX / UI Notes

- Edge cases: Ctrl/Cmd+R does nothing in the System stack; Ctrl/Cmd+T opens a new stack; closing a web stack from the list leaves the shown own page.

## 10. Technical Notes

- Proposed approach: `SystemStack` in stacks' main process; views follow it with `src/shared/system-page.ts`, which replaces `make-way.ts`.
- Process split: `stacks:open-system-page`, `stacks:close-system-page`, `stacks:system` (UI → main), `stacks:system-changed` (main → UI).
- Dependencies: navigation reports `requested`, agent reports `onRunStart`.

## 11. Acceptance Criteria

- [x] With history open, a click on the current stack or on any page shows the web page.
- [x] Going back to the System stack shows the page as it was left.
- [x] Search in the list and in the stack finds the browser's pages; Ctrl+Tab includes the stack.
- [x] Closing the last page removes the stack and shows the web page.
- [x] The System stack isn't in `stacks.json`, the stack history or the assistant's list.

## 12. Testing / Verification

- Automated test coverage: `main.test.ts › the System stack`, UI tests of each page, `e2e/stacks.spec.ts › the browser’s own pages…`.
- Regression considerations: opening history results, restoring stacks, first start with the welcome page.

## 13. Rollout / Follow-up

- Follow-up work: –

## 14. Changes during implementation

–
