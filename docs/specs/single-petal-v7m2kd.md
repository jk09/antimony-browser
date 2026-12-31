# Feature Specification: Closing only the current page

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | × and Ctrl+W close one page, Ctrl+Alt+W its child pages too |
| **Spec ID** | single-petal-v7m2kd |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-31 16:00 +00:00 |
| **Last updated** | 2026-12-31 16:20 +00:00 |
| **Affected features** | stacks, menu, agent |
| **Target release** | 0.1.0 |
| **Related links** | [falling-leaf-u6r3nc](./falling-leaf-u6r3nc.md) (animation and Undo, now for Ctrl+Alt+W), [steadfast-perch-j2m8wq](./steadfast-perch-j2m8wq.md) (replaced: the pages between go no more) |

## 2. Summary

- **Problem statement:** Closing a page with × or Ctrl+W may close the pages opened from it as well.
- **Desired outcome:** × and Ctrl+W close the current page only; Ctrl+Alt+W closes it with its child pages.

## 3. Background and Context

- **Current behavior:** ×, Delete and Ctrl+W close a page with its branch, except the page on screen when that is in it.
- **Motivation:** The request: "The default x button and the Ctrl+W command should only close the current page, while Ctrl+Alt+W should be bound to the current practice of closing the part of the child/leaf pages as well. Modify also the hint popup".

## 4. Goals

- Goal 1: No page closes that the user didn't point at, unless they ask for it.

## 5. Non-Goals

- Undo for a single page.
- Closing a whole tab in the overview.

## 6. User Stories

- As a user, I want to close a page and keep the ones I opened from it.
- As a user, I want one key that clears a page away with everything opened from it.

## 7. Functional Requirements

1. ×, Delete on a row and Ctrl/Cmd+W close one page. The pages opened from it move up to the page it was opened from.
2. Closing the first page puts the first page opened from it in its place, over the others; the tab keeps its name, colour and icon.
3. When the current page closes, the page it was opened from is shown; for the first page, the child visited last. Closing the only page closes the tab.
4. Ctrl/Cmd+Alt+W, File → Close Page with Child Pages and the ribbon's Page folder close the current page with all pages under it, with the animation and Undo; for the first page that is the whole tab.
5. The tooltip of the current page's × names both keys.
6. The assistant's `close_page` closes one page; with `children` the pages under it too, and its approval says which.

## 8. Non-Functional Requirements

- Performance: Closing a page that isn't shown loads nothing.
- Reliability: A page is never under a newer one, which restoring from the tab history relies on.
- Security: One new IPC channel, `stacks:close-branch`, checked like `stacks:close-node`.
- Privacy: As before.
- Accessibility: `aria-keyshortcuts` of the × stays Ctrl+W, which is what it does.
- Platforms: On Windows Ctrl+Alt is AltGr. Where the layout types a character with W (`|` on Czech and Slovak ones), the key types it and closes nothing; the menu item works.

## 9. UX / UI Notes

- User flow: × → the page goes, its child pages stay. Ctrl+Alt+W → they go one after another, Undo for 10 s.
- Visual considerations: The tooltip has two lines.
- Edge cases: Holding Ctrl+Alt+W closes once; behind the overview and while the assistant runs it does nothing.

## 10. Technical Notes

- Proposed approach: `removeNode` in `shared/tree.ts`; `closePages` in `main.ts`, shared by the UI and the assistant. `cutAround` and `rejoin` go: a close that keeps the page on screen is now a single close.
- Process split: As before: main closes, the UI animates.
- Dependencies: None new.
- Risks / unknowns: Not tried on Windows.
- Open questions: None.

## 11. Acceptance Criteria

- [x] × and Ctrl+W close one page; the pages opened from it stay.
- [x] Ctrl+Alt+W closes the current page with its branch, and Undo brings it back.
- [x] AltGr+W that types a character closes nothing.
- [x] The tooltip names both keys.
- [x] The assistant can do both, after approval.

## 12. Testing / Verification

- Manual test plan: Follow two links, go back to the first, ×; the same with Ctrl+Alt+W and Undo.
- Automated test coverage: `shared/tree.test.ts › closing one page`, `shared/keys.test.ts`, `main.test.ts`, `ui/TabList.test.tsx`, `ui/Breadcrumbs.test.tsx`, `e2e/stacks.spec.ts › closes pages…`
- Regression considerations: Restoring a tab whose first page was closed.

## 13. Rollout / Follow-up

- Rollout plan: Ships with the next build.
- Follow-up work: –

## 14. Changes during implementation

None.
