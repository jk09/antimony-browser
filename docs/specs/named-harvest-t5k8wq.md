# Feature Specification: Tabs named after the first page visited, a window with Ctrl+N, editing a tab from its name

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | A tab takes its name and icon from the first page reached from the search engine; Ctrl+N opens a new window; clicking the tab's name edits its name and icon |
| **Spec ID** | named-harvest-t5k8wq |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-31 17:45 +00:00 |
| **Last updated** | 2026-12-31 17:58 +00:00 |
| **Affected features** | stacks, agent, menu |
| **Target release** | 0.1.0 |
| **Related links** | PR #211, Specs tinted-pennant-c4x8rm, rooted-emblem-c5v8qn, second-lantern-p5t9wd, ADRs 0033, 0036, 0038 |

## 2. Summary

- **Problem statement:** Almost every new tab starts with a search, so tabs are called `bing-com`, `bing-com-2`, … and show the search engine's icon.
- **Desired outcome:** A tab is called after the first page the search led to and shows its icon. Ctrl+T opens a tab, Ctrl+N a window. The name over the pages is where name, colour and icon are edited.

## 3. Background and Context

- A tab opened at the home page was named after the first page under it, also when that was the search engine's results page; a tab whose first page was a results page (opened from a link, or with its home page closed) kept the search engine's name.
- Ctrl+T and Ctrl+N both opened a tab. The button with the tab's name opened the overview, which Ctrl+Tab and the ribbon's icon open too.

## 4. Goals

- No tab keeps a search engine's name or icon once another page was opened in it.
- Ctrl/Cmd+N opens a window with a new tab at the home page.
- One click on the tab's name to change its name, colour and icon.

## 5. Non-Goals

- Renaming a tab whose name the user chose, or following later pages.
- Several tabs in a window other than the browser window (ADR 0036).

## 7. Functional Requirements

1. A **search page** is a page of a known search engine (its start and results pages, not its maps or mail), or, in a tab that opened at the home page, a page of the home page's site with a search in its address (`?q=`, `?query=`…).
2. A tab is named after its first page, in the order they were opened, that is neither the home page it opened at nor a search page. Its icon is that page's.
3. Until there is one, the tab is named after what was searched for, and shows the search engine's icon. That name is provisional: the first other page replaces it once its title is known (or, without a title, once it has loaded).
4. A name the user or the assistant gave is never replaced, also when given while the name was provisional.
5. Open tabs from before that are still called after their search engine's host are renamed at the next start.
6. Ctrl/Cmd+T opens a new tab. Ctrl/Cmd+N (File → New Window, the ribbon's Tabs folder, the assistant's `new_window`) opens a new window with a new tab at the home page, with the keyboard in it. Holding the key opens one.
7. A window closed while its tab has nothing but the home page takes that tab with it; otherwise the tab goes back to the others as before.
8. A click on the tab's name opens a popup under it with the name, selected, and the colours and icons. Enter or a click elsewhere keeps the name typed, Escape leaves it as it was; colours and icons apply at once. It works in the browser window and in a tab's own window, there for that tab only. The browser's own tab (system) can't be edited.

## 12. Acceptance Criteria

- [x] Home page → results → page: the tab has the page's name and icon – `shared/tree.test.ts`, `shared/look.test.ts`, `e2e/stacks.spec.ts`
- [x] A results page as the first page doesn't name the tab for good – `shared/tree.test.ts`
- [x] Only a search: named after what was searched for – `shared/tree.test.ts`
- [x] A name given by the user stays – `main.test.ts`
- [x] A `bing-com-2` from before is renamed at start – `main.test.ts`
- [x] Ctrl+N opens a window with the home page; Ctrl+T a tab – `main.test.ts`, `shared/keys.test.ts`, `e2e/stacks.spec.ts`
- [x] An unused window leaves no tab behind – `main.test.ts`
- [x] A click on the name edits name, colour and icon in both kinds of window – `ui/TabList.test.tsx`, `main.test.ts`, `e2e/stacks.spec.ts`

## 14. Changes during implementation

- The assistant's `new_window` takes no address: its tools act on the window it runs in.
- The bridge call that opened the overview from the tab's name (`requestOverview`) is gone; Ctrl+Tab, the ribbon's icon and File → All Tabs… open it.
