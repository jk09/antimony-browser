# Feature Specification: Viewer mode

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Viewer mode |
| **Spec ID** | quiet-column-v9k4tr |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-30 10:45 +00:00 |
| **Last updated** | 2026-12-30 12:25 +00:00 |
| **Affected features** | viewer (new), agent, appearance, prompt |
| **Target release** | 0.1.0 |
| **Related links** | [ADR 0037](../adr/0037-simplify-pages-in-place-with-our-own-script.md) |

## 2. Summary

- **Problem statement:** Many pages are hard to read: small type, wide or narrow lines, menus and extras around the text.
- **Desired outcome:** Any page can be shown simplified, with the reader's font, background colour and column width.

## 3. Background and Context

- **Current behavior:** Pages show only as their sites draw them; Ctrl+wheel zooms them.
- **Motivation:** The request: "Add a viewer mode which displays any page simplified, with configurable font, background color, column width".

## 4. Goals

- Goal 1: Show the main text and pictures of any page in one column.
- Goal 2: Let the reader set font, text size, background and column width.

## 5. Non-Goals

- Forms, embedded frames and drawings (SVG, canvas) in the simplified page.
- Settings per site, turning it on by itself, any font installed on the computer.
- Reading aloud, saving or printing the simplified page.

## 6. User Stories

- As a reader, I want a long page in my own font and colours, so that my eyes don't tire.

## 7. Functional Requirements

1. F9, a button beside the page's title, File → Viewer Mode and `/viewer` turn it on and off.
2. The page's main text, headings, lists, tables, code, formulas, pictures and links show in one column, without menus, sidebars, comments and hidden parts. A page with little running text shows all of its main part.
3. A bar under the page sets one of six fonts, the text size (12–32 px), the background (five presets or any colour) and the column width (40–160 characters), applied at once.
4. The text colour follows from the background.
5. The settings hold for every page and window and are kept after a restart; Reset restores the defaults.
6. The viewer stays on in the tab while links are followed, and follows pages that change themselves.
7. A page with nothing to simplify is shown as it is, and the bar says so.
8. Turning it off gives the page back as it was.

## 8. Non-Functional Requirements

- Performance: a page that keeps changing is read again at most once a second, less often when that takes long.
- Security: only listed elements and attributes are copied; the page can't reach the copy.
- Privacy: nothing is sent anywhere; only the four settings are stored.
- Accessibility: text and links have at least 4.5:1 on any background; every control works with the keyboard.
- Platforms: the fonts fall back to the platform's nearest.

## 9. UX / UI Notes

- Visual considerations: the bar is under the page, like find's, because page views cover the browser's UI.
- Edge cases: the assistant reads the page underneath; when it clicks or types, the viewer goes off first.

## 10. Technical Notes

- Proposed approach: an isolated-world script draws the copy over the page (ADR 0037).
- Process split: `viewer:state`, `viewer:toggle`, `viewer:update` (UI → main); `viewer:state-changed` (main → UI).
- Dependencies: navigation's `onPageArea`. The contrast functions move from appearance to `src/shared/`.

## 11. Acceptance Criteria

- [x] F9, the button, the menu and `/viewer` turn it on and off.
- [x] Menus, sidebars, footers, hidden text and scripts are not in the simplified page.
- [x] Font, size, background and width apply at once and are kept after a restart.
- [x] It works on a page with the strictest content security policy, and stays on across links.
- [x] Find in page works in it, and leaving it restores the page.

## 12. Testing / Verification

- Automated test coverage: `viewer/main.test.ts`, `viewer/shared/settings.test.ts`, `viewer/ui/ViewerBar.test.tsx`, `e2e/viewer.spec.ts`, `e2e/prompt.spec.ts › with page access…`.
- Manual test plan: news sites, Wikipedia and a web app; F9 on Windows and macOS.

## 13. Rollout / Follow-up

- Follow-up work: settings per site, more fonts, if wanted.

## 14. Changes during implementation

- Built before the spec was approved, since all of it can be undone; approved by merging [PR 158](https://github.com/jk09/antimony-browser/pull/158).
