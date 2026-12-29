# Feature Specification: Closing a page shows its child pages go, with Undo

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Animated closing of a page's branch, with Undo |
| **Spec ID** | falling-leaf-u6r3nc |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-29 17:30 +00:00 |
| **Last updated** | 2026-12-29 17:33 +00:00 |
| **Affected features** | stacks |
| **Target release** | 0.1.0 |
| **Related links** | [nimble-anchor-w3p8kd](./nimble-anchor-w3p8kd.md) (closing pages), [kept-thicket-r7n3qa](./kept-thicket-r7n3qa.md) (stack history), changed by [steadfast-perch-j2m8wq](./steadfast-perch-j2m8wq.md) |

## 2. Summary

- **Problem statement:** Closing a page closes the pages opened from it at once. That is right but unusual, and nothing tells the user.
- **Desired outcome:** The user sees the child pages go, and can take it back.

## 3. Background and Context

- **Current behavior:** The closed page and its branch vanish from the tree in one step. Only the stack history brings closed pages back, one by one.
- **Motivation:** The request: an animation in which the child pages disappear one after another, the leaf pages first, back to the page closed by hand, and an undo button shown for a while.

## 4. Goals

- Goal 1: It is plain that, and which, child pages closed.
- Goal 2: One click brings them all back.

## 5. Non-Goals

- Undo for a page without children, for stacks closed in the overview, or for what the assistant closes.
- More than one step of undo, or undo after a restart (the stack history covers both).
- Anything shown while the stacks panel is hidden.

## 6. User Stories

- As a user, I want to see the child pages go so that I understand what closing a page does.
- As a user who closed too much, I want Undo so that I'm back where I was.

## 7. Functional Requirements

1. Closing a page with children (×, Delete, Ctrl/Cmd+W) makes the rows of its branch fade and collapse one after another, from the bottom of the branch up: a page goes only after all pages opened from it, the closed page last.
2. The whole animation takes at most 1.5 s, however many pages there are.
3. Closing the root closes the stack: its tree goes the same way before the next stack's tree shows.
4. Under the tree "Closed *title* and *n* pages opened from it" and **Undo** show for 10 s, longer while the pointer or focus is on them.
5. Undo puts the pages back where they were and shows the page shown before the close, unless the user has gone to another page since. A closed stack comes back in its place in the order; a new stack that only opened because the last one closed goes.
6. Undo is for the last close only, and isn't offered once it is impossible, or after a page was deleted from history.

## 8. Non-Functional Requirements

- Performance: CSS animation only; no render per page.
- Reliability: Main closes the pages at once; the animation is only a picture of them, so nothing depends on it finishing.
- Security: One new IPC channel, `stacks:undo-close`, which takes only the id of the last close.
- Privacy: The closed pages are kept in memory only, and dropped when a page is deleted from history or history is cleared.
- Accessibility: No animation with reduced motion; the text is announced; disappearing rows are hidden from assistive technology.
- Platforms: No differences.

## 9. UX / UI Notes

- User flow: × on a page → its branch goes, leaves first → Undo at the bottom of the panel.
- Visual considerations: The bar is at the bottom, so the tree doesn't move under the pointer.
- Edge cases: During a search the tree isn't shown: no animation, but Undo.

## 10. Technical Notes

- Proposed approach: `shared/leaving.ts` gives each row its start time; `TabList` keeps drawing the old rows until the end. `shared/tree.ts` gains `branchOf` and `restoreBranch`.
- Process split: Main keeps the last closed branch and publishes `StacksState.closed`; the UI animates and times the offer.
- Dependencies: None new.
- Risks / unknowns: A restored stack's pages load again; what was typed in them is lost.
- Open questions: None.

## 11. Acceptance Criteria

- [x] Closing a page with children makes them go one after another, leaves first, the closed page last.
- [x] A branch of 500 pages takes no longer than 1.5 s.
- [x] Undo brings back the branch, or the whole stack, at the page shown before.
- [x] Undo goes after 10 s, not while pointed at.
- [x] Nothing deleted from history comes back.

## 12. Testing / Verification

- Manual test plan: Close a page with several levels of children; Undo; the same with a stack's first page.
- Automated test coverage: `shared/leaving.test.ts`, `shared/tree.test.ts`, `main.test.ts › undoing a close`, `ui/TabList.test.tsx › closing a page with children`, `e2e/stacks.spec.ts › closes pages…`
- Regression considerations: Closing a page without children is as before.

## 13. Rollout / Follow-up

- Rollout plan: Ships with the next build.
- Follow-up work: Show the offer while the stacks panel is hidden, if missed.

## 14. Changes during implementation

None.
