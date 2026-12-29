# Feature Specification: Zoom with the mouse wheel

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Ctrl+mouse wheel zooms what is under the pointer |
| **Spec ID** | turning-dial-c7m4xs |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-29 18:25 +00:00 |
| **Last updated** | 2026-12-29 18:35 +00:00 |
| **Affected features** | navigation, history |
| **Target release** | 0.1.0 |
| **Related links** | [brass-lens-z4k9qe](./brass-lens-z4k9qe.md) (zooming the chrome UI) |

## 2. Summary

- **Problem statement:** Zoom works only from the keyboard and the menu, and only for the chrome UI; web pages can't be zoomed at all.
- **Desired outcome:** Ctrl+mouse wheel zooms, as in other browsers.

## 3. Background and Context

- **Current behavior:** Electron reports Ctrl+wheel (`zoom-changed`) but does nothing with it.
- **Motivation:** The request: "tie the zoom to the mouse wheel".

## 4. Goals

- Goal 1: Ctrl+wheel over a page zooms the page; over the chrome UI it zooms the chrome UI.
- Goal 2: One key returns everything to 100 %.

## 5. Non-Goals

- Zooming with the wheel alone; it scrolls.
- Changing what Ctrl/Cmd + and − zoom (the chrome UI).
- Showing the zoom level.
- Ctrl+wheel on macOS: Chromium doesn't report it there; pinching zooms.

## 7. Functional Requirements

1. One wheel notch is one step of `ZOOM_FACTORS` (50–300 %), for pages and the chrome UI.
2. A page that handles Ctrl+wheel itself (maps, drawing tools) keeps it.
3. Ctrl/Cmd+0 resets the chrome UI and the page being looked at.
4. A stack's own window behaves the same way.
5. On the history map, Ctrl+wheel zooms the chrome UI and not the map as well.

## 8. Non-Functional Requirements

- Security: no new IPC; web content gets nothing.
- Privacy: Chromium keeps the zoom per site in the profile, so the sites whose zoom was changed are stored there.
- Platforms: Windows and Linux.

## 10. Technical Notes

- `zoomWithWheel` (`src/app/main/zoom.ts`) listens to `zoom-changed` on every page and chrome UI webContents.

## 11. Acceptance Criteria

- [x] Ctrl+wheel over the page zooms only the page, over the chrome UI only the chrome UI (e2e)
- [x] The wheel without Ctrl doesn't zoom (e2e)
- [x] Each reported notch is one step (unit)
- [x] Actual Size resets both (e2e)
- [x] It works in a stack's own window (by hand, with X11 wheel input)

## 12. Testing / Verification

- Manual test plan: turn a real wheel with Ctrl over the page, the panels and a stack's own window.
- Automated test coverage: `src/app/main/zoom.test.ts`, `e2e/prompt.spec.ts`

## 13. Rollout / Follow-up

- Follow-up work: none planned.

## 14. Changes during implementation

- Written and implemented in one go from the request; review happens on the pull request.
- Electron's simulated wheel events (`sendInputEvent`) report each turn twice; real wheel input under X11 reports it once. The e2e test therefore checks directions, not step sizes.
