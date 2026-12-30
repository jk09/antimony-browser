# Feature Specification: A page picked in the history opens in its stack

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Picking a page in the history opens the stack that contains it again |
| **Spec ID** | homing-thread-v3k8qd |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-30 15:02 +00:00 |
| **Last updated** | 2026-12-30 15:02 +00:00 |
| **Affected features** | history, stacks |
| **Target release** | 0.1.0 |
| **Related links** | [kept-thicket-r7n3qa](./kept-thicket-r7n3qa.md) (the stack history), [ADR 0028](../adr/0028-keep-every-stacks-pages-in-a-database-of-their-own.md) |

## 2. Summary

- **Problem statement:** A page picked in `/history` loads as a new page of whatever stack is current. The pages it belonged with stay out of sight, and an unrelated stack grows.
- **Desired outcome:** The page comes back among the pages it was visited with.

## 3. Background and Context

- **Motivation:** The request: "when a page is selected in the history, the stack which contains the page is open again".

## 4. Goals

- Goal 1: Picking a visited page shows it in its own stack, whether that stack is open or closed.

## 5. Non-Goals

- Addresses typed or suggested in the prompt, and what the assistant opens: they still open in the current stack.
- Recording which stack visits from before the stack history belonged to.

## 6. User Stories

- As a user, I want the pages around an old page back when I pick it, so that I can go on where I was.

## 7. Functional Requirements

1. A page picked in the History list, in Recall or on the history map opens in the stack that contains it: an open stack is switched to (its own window is raised), a closed one is restored with all its pages. The picked page is shown.
2. A page that was closed in an open stack goes back into that stack's tree.
3. With several stacks, one that still has the page open comes first, then the one where it was visited last.
4. A page in no recorded stack (visited before stacks were recorded, imported, or its stack was deleted) opens in the current stack, as before. So does one whose stack can't be restored.
5. While the assistant runs, a picked page opens in the current stack, as before: stacks can't be switched then.

## 8. Non-Functional Requirements

- Performance: one indexed lookup per click.
- Security: the new IPC channel takes an address from the chrome UI only and opens nothing but recorded pages.
- Privacy: nothing new is stored or sent.
- Accessibility: no change; the same buttons.
- Platforms: no differences.

## 9. UX / UI Notes

- User flow: `/history` → a page → its stack, at that page.
- Edge cases: with 50 stacks open, restoring one closes the least recently used one, as any new stack does.

## 10. Technical Notes

- Proposed approach: `stacks:open-visited` finds the page in `stack-history.sqlite` by the address history knows it by, and answers whether it opened it; the history pages load the address otherwise.
- Dependencies: –

## 11. Acceptance Criteria

- [x] Picking a page of a closed stack restores the stack at that page
- [x] Picking a page of another open stack switches to it, a closed page of it included
- [x] With several stacks the order of requirement 3 decides
- [x] A page in no stack still opens
- [x] History, Recall and the map behave the same

## 12. Testing / Verification

- Automated test coverage: `stacks/main/archive.test.ts`, `stacks/main.test.ts`, `history/ui/*.test.tsx`, `e2e/stacks.spec.ts`

## 13. Rollout / Follow-up

- Follow-up work: –

## 14. Changes during implementation

- –
