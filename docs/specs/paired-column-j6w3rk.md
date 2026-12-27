# Feature Specification: Stack list and pages side by side

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | The left panel shows all stacks in one column and the selected stack's pages, joined by guide lines, in a second one |
| **Spec ID** | paired-column-j6w3rk |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-27 13:00 +00:00 |
| **Last updated** | 2026-12-27 13:15 +00:00 |
| **Affected features** | stacks, navigation, prompt |
| **Target release** | 0.1.0 |
| **Related links** | [twin-harbor-c4n8vy](./twin-harbor-c4n8vy.md) (left panel), ADR 0008 |

## 2. Summary

- **Problem statement:** The left panel shows one stack's pages; the other stacks hide in a drop-down that covers them. Long runs of links are indented until every deeper page looks like a sibling, and the middle of a long stack is cut out.
- **Desired outcome:** Stacks and pages are both always visible, and the lines beside the pages show how the user got from one to the next.

## 3. Background and Context

- **Motivation:** The request: "I want it to show the list of stacks, and to the right of the list of stacks I want a similar vertical list of tabs in the selected stack (with guidelines which show the traversal order of tabs in a particular stack)".
- **Reading chosen:** Traversal order = which page each page was opened from, in tree order, as the stack stores it. A stack keeps only the last visit of each page, so a purely chronological list with repeat visits isn't possible with the stored data.

## 4. Goals

- Goal 1: Switch stacks with one click, without opening anything.
- Goal 2: Follow the path through a stack by eye, also in stacks of hundreds of pages.

## 5. Non-Goals

- Non-goal 1: Browsing a stack's pages without switching to it.
- Non-goal 2: Remembering column widths across restarts.

## 6. User Stories

- As a user with 50 stacks, I want them listed beside the pages so that I can move between them quickly.
- As a user of a 375-page stack, I want lines between its pages so that I see which led to which.

## 7. Functional Requirements

1. The left column lists all stacks in the user's order: name, number of pages, first page's title. The current one is highlighted. Everything the drop-down did stays: search over stacks and all pages, new, close, rename, reorder, mute, Ctrl+Tab highlight.
2. The right column lists all pages of the current stack, scrolling instead of cutting out the middle.
3. Each page has a dot, joined to the page it was opened from. The latest page opened from it continues straight down; earlier ones branch off to the right. A run of links needs no indentation.
4. The panel (320–900 px, 400 at start) and the stack column (120–600 px, 180 at start) resize by dragging or ← →.
5. Both columns keep the current row in view.
6. The assistant panel's header shows a page restored at start (it said "New tab" until the next navigation).

## 8. Non-Functional Requirements

- Performance: Up to 50 stacks and 500 pages are plain rows.
- Security: New IPC `navigation:state` returns to the chrome UI what `navigation:state-changed` already sends it.
- Accessibility: The lines are decoration; the tree keeps its levels for screen readers.

## 9. UX / UI Notes

- Edge cases: More than nine lanes share the last one. The page is narrower than before at the start sizes; Ctrl/Cmd+B hides the panel.

## 10. Technical Notes

- Proposed approach: `StackHeader` becomes `StackColumns`; `shared/guides.ts` computes the lines from the rows; `collapse` and the full-stack overlay go.

## 11. Acceptance Criteria

- [x] All stacks and the current stack's pages are visible side by side; a click on a stack switches to it
- [x] Guide lines join each page to the one it was opened from; runs stay in one lane
- [x] Every page of a long stack is listed
- [x] Search, rename, reorder, close, mute and Ctrl+Tab work in the list
- [x] After a restart the assistant panel's header shows the restored page

## 12. Testing / Verification

- Manual test plan: Open a stack of several hundred pages and scroll it; resize both edges.
- Automated test coverage: `shared/guides.test.ts`, `ui/StackColumns.test.tsx`, `ui/StacksPanel.test.tsx`, `e2e/stacks.spec.ts`

## 13. Rollout / Follow-up

- Follow-up work: none; the README's other screenshots were retaken.

## 14. Changes during implementation

- Written and implemented in one go from the request; review happens on the pull request.
