# Feature Specification: Icon ribbon instead of the menu bar

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | A ribbon of icons and folder buttons on top of every window |
| **Spec ID** | bright-gantry-w3n7kt |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-31 09:36 +00:00 |
| **Last updated** | 2026-12-31 09:45 +00:00 |
| **Affected features** | menu, navigation |
| **Target release** | 0.1.0 |
| **Related links** | [standing-lintel-r5v8qk](./standing-lintel-r5v8qk.md) (the menu bar it replaces), ADR 0047 |

## 2. Summary

- **Problem statement:** Going between pages, zooming and the viewer mode need a shortcut, a menu or the assistant, though they should be instant and predictable.
- **Desired outcome:** They are icons in a ribbon that replaces the menu bar; the other menu commands are in the ribbon's folder buttons.

## 3. Background and Context

- **Motivation:** The request: "Replace with minimalistic icons in the menu bar, also change the menu bar into an icon based ribbon (like in MS Outlook or Word). Also add such functionality for zoom and viewer mode. The remaining commands from the current menu bar should go into the ribbon folder-buttons."
- **Reading chosen:** One row, as Outlook's simplified ribbon. The zoom icons zoom the page, not the browser around it.

## 5. Non-Goals

- What the assistant can and can't do (bookmarks, notes, navigation): a change of its own.
- Changing `/menu`, the shortcuts or macOS's menu bar.

## 7. Functional Requirements

1. Icons: back, forward, reload (stop while loading); new tab, all tabs; page zoom out, percent (click resets), in; viewer mode, marked while on.
2. Folders: Tabs, Page, Edit, Assistant, View, More. Every menu item that isn't an icon is in one; an item no folder names is under More.
3. An icon that can't act is dimmed: no page, nowhere to go back or forward, or one of the browser's own pages or the overview in the page's place.
4. Used with the mouse, the ribbon gives the keyboard back to what had it, and Edit acts there.
5. Hints name each icon and its shortcut. ← → Home End move along the ribbon, ↓ opens a folder; Alt does nothing.
6. Every button fits the narrowest window (480 px): folder names go first.
7. Every window has it. macOS has the icons only.

## 8. Non-Functional Requirements

- Security: one new IPC call, `navigation:zoom`, taking 1, -1 or 0.
- Accessibility: `toolbar` with labelled groups, one tab stop.

## 11. Acceptance Criteria

- [x] Back, forward, reload, zoom and viewer mode work from the ribbon, and the page keeps the keyboard
- [x] The percent follows the icons, Ctrl+mouse wheel and Ctrl+0
- [x] Every former menu item is in a folder or an icon, except Zoom of the Window menu (macOS only)
- [x] Icons are dimmed without a page, over the overview and on the browser's own pages
- [x] Everything fits at 1000, 620 and 480 px
- [x] Light and dark look right (screenshots)
- [ ] Tried on Windows and macOS (left to the owner)

## 12. Testing / Verification

- Automated test coverage: `src/features/menu/ui/Ribbon.test.tsx`, `src/features/menu/shared/ribbon.test.ts`, `src/features/navigation/main.test.ts`, `e2e/menu.spec.ts`

## 14. Changes during implementation

- Built before the spec was approved, since all of it can be undone; approved by merging [PR 193](https://github.com/jk09/antimony-browser/pull/193).
- The buttons that repeated the ribbon (reload and new tab over the page list, the viewer button in the assistant panel) were kept at first and removed on request on 2026-12-31.
- In the ribbon, View's zoom items read Larger / Smaller Interface, Force Reload reads Reload Interface (that is what it reloads), and Close reads Close Window without Ctrl+W, which closes the page.
