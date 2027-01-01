# Feature Specification: Videos in full screen

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | The full-screen button of a video works |
| **Spec ID** | wide-curtain-f6m2tj |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2027-01-01 12:30 +00:00 |
| **Last updated** | 2027-01-01 12:45 +00:00 |
| **Affected features** | navigation |
| **Target release** | 0.1.0 |
| **Related links** | [ADR 0053](../adr/0053-let-pages-fill-the-screen.md) |

## 2. Summary

- **Problem statement:** The full-screen button of videos does nothing.
- **Desired outcome:** The video fills the screen, and Escape brings the browser back.

## 3. Background and Context

- **Motivation:** The report: "Videos do not react to Full Screen and Closed Captions button clicks".
- **Cause:** Antimony denied pages every permission, full screen included. Allowing it alone makes the window full screen while the page stays between the panels.

## 4. Goals

- Goal 1: Full screen works as in other browsers, for a page's own and for embedded players.

## 5. Non-Goals

- Non-goal 1: Captions. A player's own captions work in a test page; what fails depends on the site and is looked at separately.
- Non-goal 2: A "press Esc to leave" message.
- Non-goal 3: Other permissions (camera, notifications…).

## 6. User Stories

- As a user, I want to watch a video on the whole screen.

## 7. Functional Requirements

1. A click on a player's full-screen button makes the window full screen and the page cover all of it.
2. Escape, the player's button and F11 end both.
3. Showing another tab, closing the tab or opening something beside the page (find bar, a panel) ends both too.
4. A window that was full screen before (F11) stays so when the video leaves.

## 8. Non-Functional Requirements

- Security: Only full screen is granted, only to web pages (ADR 0053).

## 9. UX / UI Notes

- Edge cases: Ctrl+Tab shows the overview on the full screen; choosing the same tab goes back to the video.

## 10. Technical Notes

- Proposed approach: `allowOnlyFullScreen` on the browsing session; navigation lays the view out over the whole window between `enter-html-full-screen` and `leave-html-full-screen`.

## 11. Acceptance Criteria

- [x] The page covers the full-screen window after the click, also from an embedded player
- [x] Escape, F11 and the find bar bring the browser back
- [x] So do another tab and closing the tab
- [x] Every other permission stays denied
- [ ] It works on Windows (left to the owner)

## 12. Testing / Verification

- Automated test coverage: `navigation/main.test.ts`, `src/app/main/security.test.ts`, `e2e/video.spec.ts`
- Manual test plan: On Windows, play a video, click full screen, press Escape; the same with F11 first.

## 13. Rollout / Follow-up

- Captions on the site of the report.

## 14. Changes during implementation

- Written alongside the fix from the report; review happens on the pull request.
