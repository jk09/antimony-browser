# Feature Specification: Address bar over the page

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | A thin bar over the page shows its address and becomes a text box when clicked, with a copy icon beside it |
| **Spec ID** | slender-ribbon-u5k9wc |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-27 18:35 +00:00 |
| **Last updated** | 2026-12-29 18:15 +00:00 |
| **Affected features** | navigation, stacks, welcome |
| **Target release** | 0.1.0 |
| **Related links** | [paired-column-j6w3rk](./paired-column-j6w3rk.md) (stack list and pages) |

## 2. Summary

- **Problem statement:** The page's address shows under its title in the narrow pages column, cut off after a few characters, and can't be edited or copied there.
- **Desired outcome:** The address is over the page it belongs to, with room to read it, and a click makes it editable and copyable.

## 3. Background and Context

- **Motivation:** The request: "remove the URL from the selected tab panel items; add the url into a thin bar over the page. The bar should become editable (turn into a text box with a copy button) when clicked".

## 4. Goals

- Goal 1: Read, copy or change the page's address where the page is.
- Goal 2: Every row of the pages column has the same height.

## 5. Non-Goals

- Non-goal 1: Suggestions, search or assistant requests in the bar; the prompt does those.
- Non-goal 2: Changing the assistant panel's header, which also shows the page's title and address.

## 6. User Stories

- As a reader, I want to copy the page's address with two clicks so that I can share it.
- As a user, I want to change part of an address and load it so that I don't retype it in the prompt.

## 7. Functional Requirements

1. The selected page's row shows its title only; its tooltip keeps the address. Search results keep theirs.
2. A 26 px bar over the page shows the active page's full address, cut off at the end if too long; without a page it reads "Enter a web address".
3. A click (or Enter on the focused bar) turns it into a text box with the address selected.
4. Enter loads the address in the current stack and gives the page the keyboard. Text that isn't a web address stays, with "Not a web address".
5. A copy icon at the bar's end, always visible, copies what the bar shows in one click, edited or not, and turns into a tick.
6. Escape, or focus leaving the bar, puts the page's address back.

## 8. Non-Functional Requirements

- Performance: The page keeps its size while the address is edited, whatever its length.
- Security: No new IPC; `navigation:go` still checks the address in main. Copying uses the box's selection, so no clipboard permission is granted.
- Accessibility: The bar is a labelled button; the error is announced and tied to the box.

## 9. UX / UI Notes

- Edge cases: Views that take over the page area (Recall, map, skills, welcome, appearance) hide the bar too.

## 10. Technical Notes

- Proposed approach: `navigation/ui/AddressBar.tsx` in a column with `PageArea` inside the acting frame; `PageArea` reports the new top inset by itself.

## 11. Acceptance Criteria

- [x] The selected page's row shows no address
- [x] The bar shows the page's address and follows navigations and restored pages
- [x] A click makes it a text box; Enter loads a changed address, Escape or leaving restores it
- [x] Copy puts the address on the clipboard
- [x] The page view starts below the bar and keeps its size while editing and with a long address

## 12. Testing / Verification

- Manual test plan: Edit the address, then click into the page: the bar shows the page's address again (Playwright emulates focus, so e2e can't cover this).
- Automated test coverage: `navigation/ui/AddressBar.test.tsx`, `stacks/ui/StackColumns.test.tsx`, `e2e/navigation.spec.ts`

## 13. Rollout / Follow-up

- Follow-up work: Retake the README screenshots, which show the address in the pages column.

## 14. Changes during implementation

- Written and implemented in one go from the request; review happens on the pull request.
- 2026-12-27, after release: the Copy button, which only showed while editing, became the always visible copy icon on request ("always visible and instantly clickable copy icon instead of the button with Copy text").
- 2026-12-29, after release: the bar, with its copy icon and the passwords key beside it, was removed from the main window on request ("remove the URL bar"). Requirements 2 to 6 no longer hold there: the assistant panel shows the address, the prompt loads one. The component stays for a stack in a window of its own (second-lantern-p5t9wd), which has no assistant panel.
