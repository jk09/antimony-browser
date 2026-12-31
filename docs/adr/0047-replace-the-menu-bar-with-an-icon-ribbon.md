# 0047. Replace the menu bar with an icon ribbon

- Status: Accepted
- Date: 2026-12-31
- Features: menu, navigation, viewer, stacks, – (app shell)
- Spec: bright-gantry-w3n7kt

## Context
Moving between pages, zooming and the viewer mode have to be fast and predictable, so the owner wants them as minimal icons on top of the window instead of requests to the assistant, and the menu bar (ADR 0045) turned into a ribbon like Outlook's or Word's. The other menu items go into the ribbon's folder buttons. Only commands that act at once on the interface belong there.

## Options considered
1. **Icons beside the four menus** – smallest change, but File stays a list of some twenty items.
2. **Full ribbon with tabs, as in Word** – room for large labelled buttons. Costs about 100 px of page height and a click to change the ribbon's tab, whose name would clash with the browser's tabs.
3. **One row, as Outlook's simplified ribbon** – icons for the frequent commands, then folder buttons by subject. 40 px, 12 more than the menu bar.

## Decision
Option 3. The application menu (ADR 0003) stays the source: it handles the shortcuts, `/menu` and macOS's menu bar, unchanged. The ribbon sorts its items into folders by id (`src/features/menu/shared/ribbon.ts`); an item no folder names shows under More. Icons with a state (back, forward, reload/stop, page zoom, viewer mode) use the features' own bridges. The zoom icons zoom the page; the interface's zoom is in View. macOS gets the icons without the folders, which its menu bar has. This supersedes ADR 0045's bar; its hidden native menu bar, the popups over the page and its rule that Alt does nothing stay.

## Consequences
- A feature's new menu item appears in the ribbon without extra code, under More until it is given a folder.
- The ribbon's folders and `/menu`'s menus are grouped differently: Find in Page is under Page, and is `/menu file find-in-page`.
- `NavigationState` tells the page's zoom and whether something of the browser covers the page.
