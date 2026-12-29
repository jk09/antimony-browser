# Feature Specification: Find in page

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Find in page |
| **Spec ID** | hidden-needle-r3v7kp |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-29 18:16 +00:00 |
| **Last updated** | 2026-12-29 18:36 +00:00 |
| **Affected features** | find (new), navigation |
| **Target release** | 0.1.0 |
| **Related links** | [ADR 0033](../adr/0033-give-a-stack-a-light-window-of-its-own.md) (a stack's own window) |

## 2. Summary

- **Problem statement:** There is no way to find a word in the open page.
- **Desired outcome:** Ctrl/Cmd+F finds text in the page, as in other browsers.

## 3. Background and Context

- **Current behavior:** Ctrl+F does nothing. The search boxes of the browser search pages, stacks and history, not the text of the open page.
- **Motivation:** The request: "add page search", read as finding text in the open page, since pages can already be searched for in the tab list and the overview.

## 4. Goals

- Goal 1: Find, count and step through the matches of a text in the open page.
- Goal 2: The same in a stack's own window.

## 5. Non-Goals

- Match case, whole words, regular expressions.
- Searching several pages at once, or the browser's own pages (history and the stack history have search boxes).
- Leaving Ctrl+F to pages that have a search of their own.

## 6. User Stories

- As a reader, I want to jump to a word in a long page, so that I don't have to read all of it.

## 7. Functional Requirements

1. Ctrl/Cmd+F, or File → Find in Page… (also `/menu file find-in-page`), opens a find bar with the keyboard in it, whether the page or the browser's UI had it.
2. Typing marks all matches in the page, scrolls to the first and shows "1 of 5", or "No matches".
3. Enter, F3 and Ctrl/Cmd+G go to the next match, with Shift to the previous one, round at the ends. F3 and Ctrl/Cmd+G work from the page too.
4. Escape or × closes the bar, removes the marks, leaves the match selected and gives the page the keyboard.
5. The bar closes when the page loads another document or another tab is shown. Opened while a page is loading, it stays and searches that page.
6. The last text is kept until the browser closes: opening the bar again searches for it, selected so that typing replaces it.
7. A stack's own window has its own bar, for its own page.
8. Nothing happens without a page in view (no page yet, one of the browser's own pages, the overview).

## 8. Non-Functional Requirements

- Performance: Chromium's own search; nothing runs while the bar is closed.
- Security: no new access for web pages. The UI can send only a text of up to 1000 characters and a direction.
- Privacy: the text is neither stored nor sent anywhere.
- Accessibility: usable with the keyboard; the count is announced.
- Platforms: Cmd instead of Ctrl on macOS.

## 9. UX / UI Notes

- Visual considerations: the bar is under the page. Pages are drawn over the browser's UI, so a bar can't float over them; one above would push the page down each time.
- Edge cases: the main window has no address bar, so the find bar doesn't depend on it.

## 10. Technical Notes

- Proposed approach: `webContents.findInPage` / `stopFindInPage` and `found-in-page`.
- Process split: `find:search`, `find:step`, `find:close` (UI → main); `find:open`, `find:closed`, `find:result-changed` (main → UI), registered for each window.
- Dependencies: navigation's new `onPageArea`: the page area of every window, and when its page changes.

## 11. Acceptance Criteria

- [x] Ctrl/Cmd+F opens the bar from the page and from the browser's UI.
- [x] Matches are counted, and stepping goes round in both directions and scrolls to the match.
- [x] Escape gives the page its size, the keyboard and the selected match.
- [x] The bar closes when the page changes, and offers the last text again.
- [x] A stack's own window searches its own page.

## 12. Testing / Verification

- Automated test coverage: `find/main.test.ts`, `find/ui/FindBar.test.tsx`, `find/shared/keys.test.ts`, `navigation/main.test.ts › tells other features the page of every window…`, `e2e/find.spec.ts`.
- Manual test plan: Windows and macOS: the keyboard goes to the bar on Ctrl/Cmd+F and back to the page on Escape.
- Regression considerations: the page area's size, the other shortcuts.

## 13. Rollout / Follow-up

- Follow-up work: match case, if wanted.

## 14. Changes during implementation

- Built before the spec was approved, since all of it can be undone; approved by merging [PR 149](https://github.com/jk09/antimony-browser/pull/149).
