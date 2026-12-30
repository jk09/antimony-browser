# Feature Specification: Breadcrumbs as an alternative to the tab list

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | The current stack's pages as a row of breadcrumbs above the page instead of the list at the left, with a button to switch between the two |
| **Spec ID** | level-footpath-m5x8rj |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-30 10:00 +00:00 |
| **Last updated** | 2026-12-30 10:15 +00:00 |
| **Affected features** | stacks, navigation, agent, welcome |
| **Target release** | 0.1.0 |
| **Related links** | [pinned-lantern-h7c4vx](./pinned-lantern-h7c4vx.md) (the tab list and its keys), [falling-leaf-u6r3nc](./falling-leaf-u6r3nc.md) (closing), [twin-harbor-c4n8vy](./twin-harbor-c4n8vy.md) (the panel) |

## 2. Summary

- **Problem statement:** The tab list takes at least 200 px of the page's width, also in a stack that is a single line of links.
- **Desired outcome:** The same panel can be one row above the page, with everything the list can do, and a button goes from one to the other.

## 3. Background and Context

- **Motivation:** The request: "Add as an alternative to the vertical tab list a horizontal breadcrumb panel with the same functionality, and add a button to switch between the two".
- **Reading chosen:** Breadcrumbs show one way through the tree: from the first page over the current one to the end of its branch. Other branches hang on the page they start from, so no page is out of reach.

## 4. Goals

- Goal 1: Everything the tab list does works in the breadcrumbs, with the same buttons and shortcuts.
- Goal 2: One click switches, and the choice stays.

## 5. Non-Goals

- Non-goal 1: A shortcut for switching.
- Non-goal 2: Lists that float over the page; page views cover the chrome UI.

## 7. Functional Requirements

1. A button beside Reload switches between the list and the breadcrumbs, for all windows at once; the choice is kept after a restart. The list stays the default.
2. The breadcrumbs are one row over the page and the assistant panel: the stack button, sound of other stacks, open in a window, new stack, search, reload, the switch, then the crumbs. In a narrow window the crumbs take a second row.
3. The crumbs run from the root over the current page (highlighted, with its loading sign, sound button and ×) to the end of its branch: the one the user came back from, else the page opened last. The System stack's pages are all shown.
4. A page with other branches has a button with the number of pages in them. It lists them under the row as a tree with the page they start from, with × on each; choosing a page, Escape or a click elsewhere closes the list.
5. ← → Home End move along the crumbs, ↓ opens the other branches, Enter opens, Delete closes, typing searches, Escape returns to the page, Ctrl/Cmd+E goes to the current page. The keys are listed under the row while they are used.
6. Search results open under the row. Undo is at the end of the row. Closed pages disappear one after another, as in the list.
7. A row longer than the window scrolls sideways (wheel, touchpad, keys) with faded ends; the current page stays in view.

## 8. Non-Functional Requirements

- Security: one new IPC channel, `stacks:set-breadcrumbs`, which takes a boolean.
- Privacy: `stacks.json` keeps the choice.
- Accessibility: the crumbs are a horizontal `tree` with levels; branch buttons have `aria-expanded`; no animation with reduced motion.

## 9. UX / UI Notes

- Edge cases: an open list or the results push the page down (at most 45 % of the window's height). The row itself keeps its height, so Undo or a long trail doesn't move the page.

## 11. Acceptance Criteria

- [x] The button switches both ways, keeps the focus, and the choice survives a restart
- [x] The page gets the full width beside the assistant and starts under the row
- [x] Every page is a crumb or in the list of exactly one crumb
- [x] Going back keeps the pages after the current one in the row
- [x] Closing, Undo, search, sound, reload, Ctrl/Cmd+E and Ctrl/Cmd+B work as in the list
- [x] Lists and results are never behind the page view

## 12. Testing / Verification

- Automated test coverage: `shared/trail.test.ts`, `ui/Breadcrumbs.test.tsx`, `main.test.ts › shows the pages as breadcrumbs…`, `e2e/stacks.spec.ts › the breadcrumbs over the page…`
- Not tried: Windows and macOS.

## 14. Changes during implementation

- Written and implemented in one go from the request; review happens on the pull request.
