# Feature Specification: Pin pages and close the rest

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Pin pages in a stack and close all others |
| **Spec ID** | kept-harvest-p6r3wn |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-30 16:10 +00:00 |
| **Last updated** | 2026-12-30 16:16 +00:00 |
| **Affected features** | stacks |
| **Target release** | 0.1.0 |
| **Related links** | [falling-leaf-u6r3nc](./falling-leaf-u6r3nc.md) (animation and Undo), [steadfast-perch-j2m8wq](./steadfast-perch-j2m8wq.md) (closing above the open page) |

## 2. Summary

- **Problem statement:** On the way to the page the user wants, a stack fills with intermediate pages that are of no use afterwards. They can only be closed one by one or branch by branch.
- **Desired outcome:** The user pins the pages worth keeping and closes all others at once.

## 3. Background and Context

- **Current behavior:** × closes a page with what was opened from it.
- **Motivation:** The request: "some pages in the stack should be pinnable, and I should be able to delete all pages except for the pinned so that the stack contains only the pages I need".

## 4. Goals

- Goal 1: A page of a stack can be pinned and unpinned, in the list and in the breadcrumbs.
- Goal 2: One action leaves only the pinned pages.

## 5. Non-Goals

- Protecting a pinned page from ×, Delete, Ctrl/Cmd+W or the assistant's `close_page`: they close what they name, as before.
- Pinning by the assistant, pinning stacks, a keyboard shortcut of its own.

## 6. User Stories

- As a user, I want to keep the pages I was looking for and drop the search results that led to them.

## 7. Functional Requirements

1. Every page has a pin button beside its ×; a pinned page always shows it. The File menu (and `/menu`) has Pin or Unpin Page for the page on screen.
2. With at least one pinned and one unpinned page, a button **Close N unpinned** is offered with the tree and in the breadcrumbs row; File → Close Unpinned Pages does the same. With nothing pinned there is no button and the menu item does nothing.
3. It closes every page that isn't pinned, the page on screen included. If that goes, the nearest pinned page it was opened from is shown, else the first page left.
4. A pinned page goes under the nearest pinned page it came from. Without one, the oldest is the first page and the others go under it.
5. The stack keeps its name, colour, icon and place.
6. The pages disappear one after another, and Undo brings all of them back as they were, for one page too.
7. Pins stay after a restart, in a stack's own window, and when a closed stack is restored.

## 8. Non-Functional Requirements

- Performance: No page load unless the page on screen closes.
- Reliability: `stacks.json` stays readable by the version before; at 500 pages unpinned ones are dropped first.
- Security: Two IPC channels, for the chrome UI and a stack's own window, about the stack shown there only.
- Privacy: Which pages are pinned is stored with the stack and its record, and goes with them.
- Accessibility: The pin is a toggle button named after the page (`aria-pressed`).
- Platforms: No differences.

## 9. UX / UI Notes

- User flow: Pin the pages worth keeping → Close 5 unpinned → only those are left; Undo for 10 seconds.
- Edge cases: The browser's own pages can't be pinned. Closing waits for the assistant, pinning doesn't.

## 10. Technical Notes

- Proposed approach: `pinned` on `StackNode`; `removeNodes`, `closeUnpinned` and `putBack` in `shared/tree.ts`; the pinned ids in the stack history's `props`, so its database doesn't change.
- Process split: UI → main `stacks:set-pinned { nodeId, pinned }` and `stacks:close-unpinned`; `StackRow.pinned` in the state.
- Dependencies: None new.
- Risks / unknowns: "Move answer pages into new stack" is built at the same time and shares `removeNodes`.
- Open questions: None.

## 11. Acceptance Criteria

- [x] A page can be pinned and unpinned in the list and in the breadcrumbs, and stays pinned after a restart.
- [x] Close unpinned leaves exactly the pinned pages, in the same stack.
- [x] The page on screen isn't reloaded if it is pinned; else a pinned page is shown.
- [x] Undo restores the original tree and the page shown.
- [x] Without a pinned page nothing can be closed this way.

## 12. Testing / Verification

- Manual test plan: Follow three links, pin the last page, Close unpinned, Undo; the same as breadcrumbs.
- Automated test coverage: `shared/tree.test.ts`, `shared/stored.test.ts`, `shared/recorded.test.ts`, `main.test.ts`, `ui/TabList.test.tsx`, `ui/Breadcrumbs.test.tsx`, `e2e/stacks.spec.ts`
- Regression considerations: Undo of the other closes.

## 13. Rollout / Follow-up

- Rollout plan: Ships with the next build.
- Follow-up work: –

## 14. Changes during implementation

None.
