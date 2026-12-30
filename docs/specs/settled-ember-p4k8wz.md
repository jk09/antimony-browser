# Feature Specification: The current page highlighted in the page history

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | The tab list shows only the page history, with the current page highlighted in it like the current breadcrumb |
| **Spec ID** | settled-ember-p4k8wz |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-30 15:00 +00:00 |
| **Last updated** | 2026-12-30 15:15 +00:00 |
| **Affected features** | stacks |
| **Target release** | 0.1.0 |
| **Related links** | [pinned-lantern-h7c4vx](./pinned-lantern-h7c4vx.md) (its requirement 1 is reverted), [steadfast-perch-j2m8wq](./steadfast-perch-j2m8wq.md), [level-footpath-m5x8rj](./level-footpath-m5x8rj.md) |

## 2. Summary

- **Problem statement:** The tab list shows the current page twice: over the tree and in it. The breadcrumbs show it once.
- **Desired outcome:** One list of pages, the current one highlighted the same way in both layouts.

## 3. Background and Context

- **Motivation:** The request: "in the vertical tab list revert back to the state when we can only see the page history, with the current page selected using the same visuals as the horizontal tab list. Keep the feature that the current page is not removed when its root and its children are. When all pages in a stack are closed, the stack itself is removed and another stack is selected".
- **Reading chosen:** The navigation keys, their hint and the quieter colours of the other pages stay: only the row over the tree goes.
- **Current behavior on closing:** Both parts asked for already work; they get tests in both layouts.

## 5. Non-Goals

- Changing the breadcrumbs.
- Undo for closing a single page.

## 7. Functional Requirements

1. No row over the tree. The current page's row has the breadcrumb's tint and bold title, its × always visible, the loading sign and the sound button.
2. It is scrolled into view when it changes and when the list gets shorter.
3. Closing a page above the current one leaves the current one open.
4. Closing a stack's last page removes the stack and shows the one used before; when it was the only one, a new one at the home page.

## 8. Non-Functional Requirements

- Security: no new IPC.
- Accessibility: contrast of text and × on the tint stays at least 4.5:1.

## 11. Acceptance Criteria

- [x] The current page is in the list once, highlighted as in the breadcrumbs
- [x] Its ×, sound button and loading sign are on its row
- [x] Closing the root keeps the page on screen, in both layouts
- [x] Closing the last page removes the stack and shows another one, in both layouts

## 12. Testing / Verification

- Automated test coverage: `ui/TabList.test.tsx`, `main.test.ts › removes a stack with its last page…`, `e2e/stacks.spec.ts › closing the last page…`

## 14. Changes during implementation

- Written and implemented in one go from the request; review happens on the pull request.
