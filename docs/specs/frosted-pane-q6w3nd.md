# Feature Specification: The window shows through the overview of all stacks

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | The overview of all stacks is semi-transparent, like Alt+Tab on Windows |
| **Spec ID** | frosted-pane-q6w3nd |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-30 14:14 +00:00 |
| **Last updated** | 2026-12-30 14:14 +00:00 |
| **Affected features** | stacks |
| **Target release** | 0.1.0 |
| **Related links** | [lofty-gallery-m7r2xd](./lofty-gallery-m7r2xd.md) (the overview), [ADR 0038](../adr/0038-draw-the-page-search-over-the-page-in-a-view-of-its-own.md) |

## 2. Summary

- **Problem statement:** The overview replaces the whole window with a plain grey surface.
- **Desired outcome:** The page and the panels show through behind the cards.

## 3. Background and Context

- **Motivation:** The request: "make the page with the list of stacks semi-transparent, so that it mimics the Alt-Tab dialog in Windows".
- **Reading chosen:** The browser's own window shows through, blurred, not the desktop behind it. Cards, search and key hints stay opaque, so they are as readable as before.

## 5. Non-Goals

- Non-goal 1: A page that keeps moving behind the overview (video stands still in the picture; its sound goes on).

## 7. Functional Requirements

1. Behind the cards the web page, the tab list and the assistant panel are visible, blurred and tinted with the theme's background.
2. Nothing flashes when it opens: the page is hidden only once its picture is drawn in the same place.
3. The overview takes the keyboard at once. A page that can't be captured within 0.3 s leaves its place plain.
4. When Windows' transparency effects are off, the overview is opaque as before.

## 8. Non-Functional Requirements

- Performance: taking the picture delays the overview by about 0.02 s, or 0.1 s in a window of 2800 × 1720 pixels (measured without a GPU).
- Security: the picture goes from main to the chrome UI only, as for the field of view, and isn't stored.

## 9. Design Notes

- The page view lies over the chrome UI, so either the page is a picture behind the overview or the overview is a view over the page, like the page search (ADR 0038). A picture was chosen, the way the field of view does it: only that can be blurred, and keyboard, dragging and focus stay in one document. The reason against a picture in ADR 0038, a frozen page, matters little for something that covers the window anyway.

## 11. Acceptance Criteria

- [x] The page and the panels are visible between the cards
- [x] The picture is exactly where the page was
- [x] Closing the overview while it opens leaves the page visible
- [x] The overview still opens when the page can't be captured

## 12. Testing / Verification

- Automated test coverage: `main.test.ts › gives a picture of the page…`, `ui/StackOverview.test.tsx › shows the page through it…`, `e2e/stacks.spec.ts › Ctrl+Tab opens the overview…`
- Not tried: Windows and macOS.

## 14. Changes during implementation

- Written and implemented in one go from the request; review happens on the pull request.
