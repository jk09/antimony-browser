# Feature Specification: New windows keep to themselves

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Ctrl+Tab, links, new tabs and closing act in the window they are used in |
| **Spec ID** | separate-lanes-r6d3kv |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-31 20:38 +00:00 |
| **Last updated** | 2026-12-31 21:29 +00:00 |
| **Affected features** | stacks, navigation |
| **Target release** | 0.1.0 |
| **Related links** | PR #216, ADRs 0036, 0052, Specs named-harvest-t5k8wq, paired-beacon-w8n3qk |

## 2. Summary
- **Problem statement:** in a window opened with Ctrl+N, Ctrl+Tab opened the overview in the first window, and a link that opens a new tab opened it there too, over the page shown.
- **Desired outcome:** a window does what is asked in it and leaves the others as they are.

## 3. Background and Context
- **Current behavior:** ADR 0036 kept the overview, new tabs and links' new tabs in the browser window.
- **Motivation:** the owner reported it on 2026-12-31, the day Ctrl+N arrived. The fix was started from that report, without a separate approval of this spec.

## 4. Goals
- The overview opens in the window in use, and switches the tab shown there.
- Links that open a new tab, and Ctrl+T, show it in the window in use.
- Closing such a tab goes back to the one before, instead of closing the window.

## 5. Non-Goals
- The browser's own pages (history, skills…) and scripts' results in other windows than the first.
- Showing one tab in two windows.

## 6. User Stories
- As a user with two windows, I want to search and follow results in one, so that the page in the other stays.

## 7. Functional Requirements
1. Ctrl+Tab, the ribbon's All tabs and File → All Tabs… open the overview in the window with the focus.
2. A tab chosen there shows in that window. One that another window shows is marked "In another window"; chosen, its window comes to the front.
3. A page's new tab (link, pop-up) shows in that page's window.
4. Ctrl+T and the overview's + open the new tab in that window.
5. When the tab a window shows closes, the window shows the one it showed before that no window shows; without one it closes. Undo is offered in the window that stays.

## 8. Non-Functional Requirements
- Security: more channels are answered to the chrome UI of every window (ADR 0052); web content gets nothing new.

## 9. UX / UI Notes
- Edge cases: a link opened in the background (Ctrl+click) adds a tab without showing it, as before.

## 10. Technical Notes
- Proposed approach: ADR 0052.

## 11. Acceptance Criteria
- [x] In a new window Ctrl+Tab opens the overview there; the first window keeps its page.
- [x] A `target="_blank"` link in a new window shows its tab there; the first window keeps its page.
- [x] Ctrl+T opens a tab in the new window; Ctrl+W on it goes back to the tab before.
- [x] A pop-up that closes itself gives way to its page in the same window.

## 12. Testing / Verification
- Automated test coverage: `stacks/main.test.ts › a stack in a window of its own`, `navigation/main.test.ts › another window`, `e2e/stacks.spec.ts › a new window keeps to itself…`
- Not tried on Windows or macOS (window focus).

## 13. Rollout / Follow-up
- None.

## 14. Changes during implementation
- None.
