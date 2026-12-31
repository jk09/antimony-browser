# Feature Specification: Sign-in pop-ups that answer their page

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Signing in through a pop-up ("Sign in with Google") works |
| **Spec ID** | returning-envoy-d7p4kx |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-31 13:30 +00:00 |
| **Last updated** | 2026-12-31 13:56 +00:00 |
| **Affected features** | navigation, stacks |
| **Target release** | 0.1.0 |
| **Related links** | [ADR 0049](../adr/0049-keep-pop-ups-linked-with-the-page-that-opened-them.md), [branching-trail-k4w9zp](./branching-trail-k4w9zp.md) (this reverses its non-goal 4) |

## 2. Summary

- **Problem statement:** Signing in with Google at archive.org ends on a blank page, and the site stays signed out.
- **Desired outcome:** The pop-up hands its result to the site and goes away.

## 3. Background and Context

- **Motivation:** The report: "signing in with Google into archive.org shows just a blank page".
- **Cause:** Antimony loaded a pop-up's address in an unrelated tab, so the pop-up had no `window.opener` to answer.

## 4. Goals

- Goal 1: Sign-in pop-ups work as in other browsers.

## 5. Non-Goals

- Non-goal 1: Pop-ups as small windows; they stay tabs.
- Non-goal 2: A pop-up blocker.
- Non-goal 3: The browser's own account chooser (FedCM).

## 6. User Stories

- As a user, I want to sign in to a site with my Google account so that I need no password of its own.

## 7. Functional Requirements

1. A pop-up a script opens is a tab with a working `window.opener`; the script gets the pop-up's window.
2. A pop-up opened empty and sent to its address later works too.
3. When the pop-up closes itself its tab goes, and the tab that opened it is shown.
4. Links that ask for a new tab behave as before, without an opener.

## 8. Non-Functional Requirements

- Security: The same web preferences, session and denied permissions as every tab; no preload (ADR 0049).

## 9. UX / UI Notes

- Edge cases: A pop-up that closes in the background changes nothing that is shown. A site in a window of its own comes to the front again.

## 10. Technical Notes

- Proposed approach: Electron's `createWindow` with the page Chromium made; a new page event `closed`.

## 11. Acceptance Criteria

- [x] A pop-up's message reaches the page that opened it, and its tab closes
- [x] The same for a pop-up opened empty
- [x] New-tab links load once and have no opener
- [ ] Signing in with Google at archive.org works (left to the owner: it needs a Google account; checked up to Google's form, which has its opener)

## 12. Testing / Verification

- Automated test coverage: `navigation/main.test.ts`, `stacks/main.test.ts`, `e2e/navigation.spec.ts` (pages of its own that behave like a sign-in)
- Manual test plan: archive.org → Log in → Sign in with Google.

## 13. Rollout / Follow-up

- None.

## 14. Changes during implementation

- Written alongside the fix from the report; review happens on the pull request.
