# Feature Specification: The same search popup over the breadcrumbs as in the list

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Under the breadcrumbs the page search floats over the page and looks like the popup in the tab list |
| **Spec ID** | twin-lantern-k8r2vd |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-30 13:36 +00:00 |
| **Last updated** | 2026-12-30 13:42 +00:00 |
| **Affected features** | stacks, navigation |
| **Target release** | 0.1.0 |
| **Related links** | [hidden-lens-w4c9pd](./hidden-lens-w4c9pd.md) (the popup), [ADR 0038](../adr/0038-draw-the-page-search-over-the-page-in-a-view-of-its-own.md) |

## 2. Summary

- **Problem statement:** Under the breadcrumbs the search popup is wider, has no shadow, makes the row taller and moves the page down.
- **Desired outcome:** The popup is the same card in both layouts.

## 3. Background and Context

- **Motivation:** The request: "the search popup in the horizontal tab list should look the same as in the vertical tab list".
- **Reading chosen:** Same width, border, shadow and results; it floats, so neither the row nor the page moves.

## 5. Non-Goals

- Non-goal 1: The list of other branches, which still pushes the page down.

## 7. Functional Requirements

1. Under the breadcrumbs the popup opens below the magnifying glass, over the page, as wide as in the list (also after the list was resized).
2. It grows with its results, at most to the window's bottom edge, and stays inside the window.
3. Keys, results and closing are as in the list: choosing a page, Escape, the magnifying glass, a click elsewhere or in the page, Ctrl/Cmd+B. The stack shortcuts work in it.
4. A stack's own window has it too.

## 8. Non-Functional Requirements

- Security: ADR 0038. No preload, no navigation, one named window; the box is validated.
- Looks: the chrome UI's stylesheet, theme and zoom.

## 11. Acceptance Criteria

- [x] The popup is as wide as in the list, with the same border and shadow
- [x] The page doesn't move when it opens or closes
- [x] Escape gives the keyboard back to the page, and all other ways to close it work
- [x] The view has no access to the app's API

## 12. Testing / Verification

- Automated test coverage: `main/search-popup.test.ts`, `ui/Breadcrumbs.test.tsx`, `e2e/stacks.spec.ts › the breadcrumbs over the page…`
- Not tried: Windows and macOS.

## 14. Changes during implementation

- Written and implemented in one go from the request; review happens on the pull request.
