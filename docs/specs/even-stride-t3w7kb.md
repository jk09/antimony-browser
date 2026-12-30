# Feature Specification: Equally wide breadcrumbs, and Alt+← and Alt+→ between them

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | All breadcrumbs have the same width; Alt+← and Alt+→ open the page before or after the current one |
| **Spec ID** | even-stride-t3w7kb |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-30 12:35 +00:00 |
| **Last updated** | 2026-12-30 12:45 +00:00 |
| **Affected features** | stacks |
| **Target release** | 0.1.0 |
| **Related links** | [level-footpath-m5x8rj](./level-footpath-m5x8rj.md) (the breadcrumbs) |

## 2. Summary

- **Problem statement:** The current page's crumb is wider than the others, so crumbs move when the current page changes, and going to the next one takes the mouse or Ctrl+E and three keys.
- **Desired outcome:** Crumbs keep their place and size, and two keys go along them from anywhere.

## 3. Background and Context

- **Motivation:** The request: "make the breadcrumbs equally wide; navigate between breadcrumbs with Alt+Left, Alt+Right".
- **Reading chosen:** The keys open the page, as Alt+← and Alt+→ do in other browsers, rather than only move the focus.

## 5. Non-Goals

- Non-goal 1: The crumbs' shape and the search box.

## 7. Functional Requirements

1. All crumbs have one width: 220 px, narrower when that fits them all in the row, but at least 130 px; past that the row scrolls. The current page's differs in colour only.
2. Alt+← opens the page of the crumb before the current one, Alt+→ the one after it; at the ends nothing happens. They work from the page and from the browser's own UI, which keeps the keyboard where it is.
3. Pressed again before the page has come, the key goes on from the page asked for. A held key acts once.
4. With the tab list at the left they go back and forward in the stack.
5. File → Previous Page and Next Page do the same, so `/menu` reaches them.

## 8. Non-Functional Requirements

- Platforms: macOS uses Cmd+[ and Cmd+], because Option+← moves by words in text.
- Security: no new IPC; the keys are consumed before web pages see them.

## 11. Acceptance Criteria

- [x] All crumbs measure the same, also with branch buttons between them
- [x] Alt+← and Alt+→ go along the row from the page, which keeps the focus
- [x] The Alt key doesn't bring up the menu bar afterwards, whichever key goes up first
- [x] The list goes back and forward with the same keys

## 12. Testing / Verification

- Automated test coverage: `shared/keys.test.ts`, `main.test.ts › steps to the page beside…`, `ui/Breadcrumbs.test.tsx`, `ui/TabList.test.tsx`, `e2e/stacks.spec.ts › the breadcrumbs over the page…`
- Not tried: Windows and macOS.

## 14. Changes during implementation

- Written and implemented in one go from the request; review happens on the pull request.
