# Feature Specification: The page search behind a magnifying glass

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | A magnifying glass (Ctrl/Cmd+Shift+F) opens the search over the stack's pages as a popup; the number of stacks goes from the stack button |
| **Spec ID** | hidden-lens-w4c9pd |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-30 13:20 +00:00 |
| **Last updated** | 2026-12-30 13:35 +00:00 |
| **Affected features** | stacks |
| **Target release** | 0.1.0 |
| **Related links** | [level-footpath-m5x8rj](./level-footpath-m5x8rj.md) (the breadcrumbs) |

## 2. Summary

- **Problem statement:** The search box and "47 stacks" take room from the stack's name and the breadcrumbs all the time, though they are rarely needed.
- **Desired outcome:** One row of icons beside the stack's name; the search box is there when asked for.

## 3. Background and Context

- **Motivation:** The request: "replace the 'Search page history' with looking glass icons (both vertical and horizontal tab lists), associate with a keyboard shortcut", then "remove 'x stacks' label" and "turn the text box 'Search page history' into an icon with the textbox popup".
- **Reading chosen:** Both changes apply to the list and the breadcrumbs.

## 5. Non-Goals

- Non-goal 1: The breadcrumbs' shape, and what the search finds.

## 7. Functional Requirements

1. The stack button shows the badge and the name only.
2. A magnifying glass replaces the search box. A click, Ctrl/Cmd+Shift+F or File → Search Page History opens a popup with the search box focused; a hidden panel is shown first. In the list all buttons are in one row.
3. The results are in the popup, under the box. In the list it lies over the list; under the breadcrumbs it starts below the magnifying glass and pushes the page down, which would cover it.
4. Choosing a page, Escape, a click on the magnifying glass or anything elsewhere closes it. The keyboard goes back to the web page, or to the current page in the tree when the search was started by typing there.
5. The shortcut with the popup open selects its text. Without pages in the stack the button is off.

## 8. Non-Functional Requirements

- Platforms: Ctrl+Shift+F has no Ctrl+Alt (AltGr) in it, and is VS Code's key for searching everywhere; Ctrl+F stays find in page.
- Accessibility: the button has a name, `aria-expanded` and `aria-keyshortcuts`; the popup is a labelled dialog.
- Security: no new IPC; the key is consumed before web pages see it.

## 11. Acceptance Criteria

- [x] No "x stacks" label in either layout
- [x] The magnifying glass and the shortcut open the popup in both layouts, also from a web page
- [x] The popup is never behind the page view
- [x] Closing it gives the keyboard back

## 12. Testing / Verification

- Automated test coverage: `shared/keys.test.ts`, `main.test.ts`, `ui/TabList.test.tsx › Ctrl+E and search`, `ui/Breadcrumbs.test.tsx`, `e2e/stacks.spec.ts`
- Not tried: Windows and macOS.

## 14. Changes during implementation

- Written and implemented in one go from the request; review happens on the pull request.
