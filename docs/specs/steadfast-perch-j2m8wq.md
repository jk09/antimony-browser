# Feature Specification: Closing a page keeps the page on screen

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Closing a page above the open one keeps the open one |
| **Spec ID** | steadfast-perch-j2m8wq |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-29 19:40 +00:00 |
| **Last updated** | 2026-12-29 19:45 +00:00 |
| **Affected features** | stacks |
| **Target release** | 0.1.0 |
| **Related links** | [falling-leaf-u6r3nc](./falling-leaf-u6r3nc.md) (animation and Undo) |

## 2. Summary

- **Problem statement:** Closing a page early in a stack also closes the page the user is reading, because it was opened from it.
- **Desired outcome:** The page on screen stays open.

## 3. Background and Context

- **Current behavior:** Closing a page closes everything opened from it; closing the root closes the stack.
- **Motivation:** The request: "when closing a sequence of pages, keep the one that is currently open. E.g. when deleting a root of page history, keep the open leaf".

## 4. Goals

- Goal 1: Earlier pages can be cleared away without losing the one on screen.

## 5. Non-Goals

- The assistant's `close_page`: its approval lists what closes, and it closes that.
- Closing a whole stack in the overview.

## 6. User Stories

- As a user, I want to close the pages that led to this one so that only this one is left.

## 7. Functional Requirements

1. Closing a page above the one on screen closes it, the pages between them and its other branches.
2. The page on screen stays, with the pages opened from it, and takes the closed page's place: under the page that one was opened from, or as the root. It isn't reloaded.
3. If the root was closed, the stack stays, with its name, colour and icon.
4. Closing the page on screen itself is as before: it goes with its children.
5. Only the pages that close are animated and counted; Undo puts the original tree back, pages opened since included.

## 8. Non-Functional Requirements

- Performance: No page load.
- Reliability: The tree stays valid in `stacks.json` and in the stack history.
- Security: No new IPC.
- Privacy: As before.
- Accessibility: As before.
- Platforms: No differences.

## 9. UX / UI Notes

- User flow: × on the first page → the others go, the page on screen moves up.
- Visual considerations: The kept page moves to its new place when the animation ends.
- Edge cases: When only one page closes there is no Undo, as for any single page.

## 10. Technical Notes

- Proposed approach: `cutAround` and `rejoin` in `shared/tree.ts`; `leavingOrder` leaves the active page's branch out.
- Process split: Main decides what stays; the UI only leaves the same rows out of the animation.
- Dependencies: None new.
- Risks / unknowns: A stack can now have a root newer than pages reopened under it.
- Open questions: None.

## 11. Acceptance Criteria

- [x] Closing the root while a leaf is on screen leaves only the leaf, in the same stack, not reloaded.
- [x] Closing a page in between moves the page on screen under that page's parent.
- [x] Undo restores the original tree.
- [x] Closing the page on screen works as before.

## 12. Testing / Verification

- Manual test plan: Follow three links, close the first page, Undo.
- Automated test coverage: `shared/tree.test.ts`, `shared/leaving.test.ts`, `main.test.ts › undoing a close`, `ui/TabList.test.tsx`, `e2e/stacks.spec.ts › closes pages…`
- Regression considerations: Restoring such a stack from the stack history.

## 13. Rollout / Follow-up

- Rollout plan: Ships with the next build.
- Follow-up work: –

## 14. Changes during implementation

None.
