# Feature Specification: An overview of all stacks instead of the stack column

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Overview of all stacks, and the tab list on the left edge |
| **Spec ID** | lofty-gallery-m7r2xd |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-29 15:20 +00:00 |
| **Last updated** | 2026-12-29 16:55 +00:00 |
| **Affected features** | stacks, history, prompt, navigation |
| **Target release** | 0.1.0 |
| **Related links** | [ADR 0032](../adr/0032-prepare-what-pages-are-about-for-the-search-over-all-stacks.md), replaces the stack column of [paired-column-j6w3rk](./paired-column-j6w3rk.md) |

## 2. Summary

- **Problem statement:** The list of all stacks takes a column of the window all the time, though it is only needed to switch.
- **Desired outcome:** Stacks are chosen in an overlay that a shortcut opens, like Win+Tab on Windows. The current stack's tabs are on the left edge.

## 3. Background and Context

- **Current behavior:** Two columns on the left: all stacks, and the current stack's pages. Ctrl+Tab highlights a stack in the list and switches when Ctrl is released.
- **Motivation:** The request: no vertical list of stacks; an overlay that stays open after the shortcut is released until a stack is selected or Esc is pressed; a search in it with partial matches over page names and their semantic content, computed beforehand; the tab list stays, leftmost.

## 4. Goals

- Goal 1: More room for the page; one tab list on the left.
- Goal 2: Any of 50 stacks is reached with a shortcut and a few letters, also by what its pages are about.

## 5. Non-Goals

- Asking a model while the user types.
- Topics for pages visited before this change, until they are visited again.

## 6. User Stories

- As a user, I want to look over my stacks at leisure and pick one, so that I needn't hold keys down.

## 7. Functional Requirements

1. Ctrl+Tab opens the overview over the whole window with the previously used stack highlighted. Pressed again it goes on to older stacks, with Shift back. Releasing the keys changes nothing. The button with the current stack's name over the tab list and File → All Stacks… open it too.
2. It closes when a stack or page is chosen or on Escape. It also gives way when something behind it is asked for (a new stack, the prompt, a page of the browser's own) or the assistant starts, and doesn't open while the assistant runs.
3. Every stack is a card in the user's order: colour and icon, name, number of pages, picture of the page last visited. Tab, Shift+Tab, arrows, Home and End move the highlight, Enter or a click switches.
4. Typing filters the cards. Every word typed has to be part of a word in the stack's name or of a page's title, address or topics; case and accents don't matter. Names rank before titles, titles before topics. A card lists up to three matching pages; a click, or Ctrl/Cmd+Enter for the first, opens one.
5. What the stack list could do moves to the cards: rename (✎, F2), colour and icon, mute, close (×, Delete with an empty search), reorder (drag, Alt+↑ ↓).
6. A page's topics are prepared when it is visited: its most used words at once, on this computer, and topics named by the selected model in the background. `/history-topics on|off` controls the latter; it is on by default.
7. The left panel holds only the current stack's pages. A stack out of sight that plays sound has a mute button there.

## 8. Non-Functional Requirements

- Performance: opens and answers each key press without a visible delay with 50 stacks and 375 pages in one.
- Reliability: a failed request for topics is repeated after ten minutes; the search works without it.
- Security: IPC arguments are checked; page data goes to the model as untrusted data.
- Privacy: ADR 0032.
- Accessibility: usable with the keyboard alone; focus stays inside; the highlight is announced through the search field.
- Platforms: Ctrl+Tab everywhere. Win+Tab belongs to Windows, and Ctrl+Alt with a letter types characters on Czech and Slovak keyboards.

## 9. UX / UI Notes

- Edge cases: closing a stack leaves the overview open; Ctrl/Cmd+W and Ctrl/Cmd+R do nothing while it covers the page; a held Ctrl+Tab steps once.

## 10. Technical Notes

- Proposed approach: `ui/StackOverview.tsx` over the window; main hides the page view, which would cover it. `StackColumns` becomes `TabList`.
- Process split: `stacks:search-index`, `stacks:overview-shown`, `stacks:request-overview` (UI → main), `overview*` commands (main → UI).
- Dependencies: history's `pageTopics`; navigation's `setHidden` names who hides the page, as the field of view does it too.

## 11. Acceptance Criteria

- [x] No list of all stacks in the window; the tab list is on the left edge.
- [x] Ctrl+Tab opens the overview, which is still open after the keys are released; Enter switches, Escape doesn't.
- [x] Part of a word of a page's title or text finds its stack while typing, without a model request.
- [x] Topics named by the model are stored and found; none are asked for sensitive pages or when turned off.
- [x] Works with 50 stacks and 375 pages in one.

## 12. Testing / Verification

- Automated test coverage: `ui/StackOverview.test.tsx`, `ui/TabList.test.tsx`, `shared/search.test.ts`, `main.test.ts › the overview of all stacks`, history's `main.test.ts › topics` and `main/topics.test.ts`, `e2e/stacks.spec.ts › Ctrl+Tab opens the overview…`.
- Manual test cases: topics from a real model, and Ctrl+Tab on Windows.
- Regression considerations: field of view, the System stack, restoring stacks.

## 13. Rollout / Follow-up

- Follow-up work: topics for pages visited earlier, if wanted.

## 14. Changes during implementation

- Double-click no longer renames a stack: a click switches at once instead of waiting for a second one.
- After the merge, asked for by Jozef: Tab goes from card to card instead of through the buttons on them. Delete closes the highlighted stack, as × can no longer be reached with Tab.
