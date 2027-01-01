# Feature Specification: Recent pages of the history stay loaded

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Going through a tab's page history keeps the pages as they were |
| **Spec ID** | waking-pages-j6t2vq |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2027-01-01 13:40 +01:00 |
| **Last updated** | 2027-01-01 13:40 +01:00 |
| **Affected features** | navigation, stacks |
| **Target release** | 0.1.0 |
| **Related links** | [ADR 0054](../adr/0054-keep-the-recent-pages-of-a-tab-loaded.md), [ADR 0008](../adr/0008-keep-live-tabs-and-show-each-tabs-navigation-as-a-tree.md) |

## 2. Summary

- **Problem statement:** Choosing another page in a tab's page history loads it again from the start. A running video, a half-filled form or the place on the page is lost.
- **Desired outcome:** It feels like switching tabs in other browsers: the recently used pages are there at once, as they were left.

## 3. Background and Context

- **Current behavior:** A tab has one page view. Every page opened in it replaces the one before; Electron has no back-forward cache (tried: a page is always built anew, also with the feature switched on).
- **Motivation:** The request of 2027-01-01.

## 4. Goals

- Goal 1: Going to a recently used page of the history shows it without loading, with its state kept.
- Goal 2: The page left that way stays as it is too, and a video in it plays on, as in a background tab.

## 5. Non-Goals

- Non-goal 1: Keeping pages over a restart.
- Non-goal 2: Keeping every page; memory has a limit.
- Non-goal 3: Keeping both of two "pages" that a site shows in one document (a single-page app). The site itself changes between them.
- Non-goal 4: A setting for the number of pages.

## 6. User Stories

- As a user, I want to look something up on another page of the tab and come back to my video where it is.

## 7. Functional Requirements

1. Going to a page of the history (list, breadcrumbs, back, forward, keys) that is kept shows it without a request to its site: scroll position, typed text, scripts and players as they were.
2. The page left by this, by a clicked link or by an address opened in the tab is kept.
3. Up to 8 pages are kept in all tabs together, besides the one each tab shows. The one left longest ago goes first, one that plays sound last. A page that went loads again when chosen.
4. A page closed in the history, or whose tab is closed, isn't kept. Neither is one that crashed or is stuck.
5. A kept page that plays is heard, and the tab's speaker, the list of sounds and muting include it.
6. While the next page loads, the one before stays in view. If nothing comes of it (a download, a stop), it stays.
7. A link clicked sends the same request as before (referrer, cookies) and the next page has the site's session storage. It can't reach the page it came from.
8. Links the page handles itself, forms and scripts that change the address work in place, as before.
9. Reload loads the page shown again.

## 8. Non-Functional Requirements

- Performance: A kept page costs memory like a background tab; hence the limit.
- Reliability: A stuck page is still ended when it is left (ADR 0041).
- Security: Kept and new pages have the same web preferences and session, no preload and no IPC.
- Privacy: Clearing the history closes kept pages whose entries it removes.

## 9. UX / UI Notes

- No new controls.

## 10. Technical Notes

- Proposed approach: a navigation tab holds several page views, one of them shown. A script in an isolated world turns a plain click on a link into a new page of the same tab; going to a page of the history that isn't kept opens it in a new view with the tab's session history.
- Dependencies: Electron `navigationHistory.restore`, `setWindowOpenHandler` with `createWindow`.
- Risks: a page opened by a link has a session history of its own, so a page's own "back" script has nowhere to go; buttons written as `history.back()` are handled.

## 11. Acceptance Criteria

- [x] Going back and choosing a page in the list show the kept page with its state, without a request.
- [x] A video goes on where it was, and plays while another page of the tab is shown.
- [x] The tab's speaker shows and mutes a kept page that plays.
- [x] The ninth page kept pushes out the oldest, which loads again when chosen.
- [x] Closing a page in the history ends it.
- [x] A link that downloads leaves the page in view.
- [x] A clicked link sends referrer and cookies as before; the next page has the session storage and no opener.
- [x] Forms, and links a page handles itself, work in place.

## 12. Testing / Verification

- Automated test coverage: `src/features/navigation/main.test.ts`, `src/features/navigation/shared/link-script.test.ts`, `src/features/stacks/main.test.ts`, `e2e/kept-pages.spec.ts`.
- Manual test plan: a YouTube video on Windows, which the cloud can't reach.

## 13. Rollout / Follow-up

- Follow-up work: a limit that follows the computer's memory, if 8 turns out wrong.

## 14. Changes during implementation

- A tab opened by a page used to close with that page's view; it now stays (`outlivesOpener`), as the view may be closed to save memory.
- The tab list's speaker mutes all loaded pages of the tab, not one of them.
