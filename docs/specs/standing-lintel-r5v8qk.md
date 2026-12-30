# Feature Specification: Menu bar that is always visible

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | A menu bar in Antimony's own style, always visible, that Alt doesn't touch |
| **Spec ID** | standing-lintel-r5v8qk |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-30 16:45 +00:00 |
| **Last updated** | 2026-12-30 17:08 +00:00 |
| **Affected features** | menu, stacks, navigation |
| **Target release** | 0.1.0 |
| **Related links** | [slate-compass-m5t2rw](./slate-compass-m5t2rw.md) (its hidden menu bar is reverted), ADR 0045 |

## 2. Summary

- **Problem statement:** Pressing Alt shows the native menu bar, which interferes with shortcuts such as Alt+→, and the bar doesn't look like Antimony.
- **Desired outcome:** The menu bar is always there, Alt never opens it, and it follows the Antimony Design System.

## 3. Background and Context

- **Motivation:** The request: "do not open the menu on Alt-... keypress, since it interferes with commands such as Alt+rightarrow. Instead, keep it visible at all times. Make it looks compatible with Antimony Design System".
- **Reading chosen:** The menus that open follow the design system too, not only the bar, and stack windows have the bar as well.

## 5. Non-Goals

- macOS, which has a system menu bar.
- Merging the bar with the window's title bar.
- Regrouping the menu items.

## 7. Functional Requirements

1. Every window has File, Edit, View and Window on its top edge on Windows and Linux, also under the overview of all stacks.
2. Alt, alone or with another key, neither shows a native menu bar nor opens a menu. Menu shortcuts keep working.
3. A click opens a menu over the page, which doesn't move; the pointer moves between open menus; clicking the button again, Escape or anything elsewhere closes it.
4. Keys in an open menu: ↑ ↓ Home End, ← → for the menu beside, Enter runs.
5. Items act on what had the keyboard before, the page or the prompt, and it gets the keyboard back.
6. Colours, corners and focus marks are the design system's, in light, dark and generated themes.

## 8. Non-Functional Requirements

- Security: the menu's view has no preload and can't navigate (ADR 0038). New IPC runs only what `menu:run` could.
- Accessibility: `menubar`, `menu` and `menuitem` roles; one tab stop.

## 11. Acceptance Criteria

- [x] The bar is visible in both kinds of window and over the overview
- [x] Alt, Alt+→ and Alt+F open no menu
- [x] Shortcuts work with the native bar hidden
- [x] Edit › Select All acts on the page's field in use
- [x] Menus work with the pointer and the keys
- [ ] Tried on Windows (left to the owner)

## 12. Testing / Verification

- Automated test coverage: `ui/MenuBar.test.tsx`, `main.test.ts`, `src/app/main/page-overlay.test.ts`, `e2e/menu.spec.ts`, `e2e/prompt.spec.ts › the native menu bar is hidden…`
- Manual: real mouse and key events on Linux (X11), light and dark.

## 14. Changes during implementation

- Written and implemented in one go from the request; review happens on the pull request.
