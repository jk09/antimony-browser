# 0045. Draw an always visible menu bar in the chrome UI

- Status: Superseded by 0047 (the bar; the hidden native menu bar, the popups and Alt doing nothing stay)
- Date: 2026-12-30
- Features: menu, stacks, – (app shell)
- Spec: standing-lintel-r5v8qk

## Context
With `autoHideMenuBar` (ADR 0007) the Alt key shows and hides the native menu bar, which gets in the way of shortcuts such as Alt+→ and moves the page. The owner wants the menu bar visible at all times, looking like the rest of Antimony. A native menu bar on Windows and Linux can't be styled. On Electron 44 the accelerators of a menu bar hidden with `setMenuBarVisibility(false)` work on Linux, with the page or the chrome UI focused, which ADR 0007 found not to be so.

## Options considered
1. **Native menu bar, always shown** – no new code, but system colours and fonts, in a dark or generated theme too.
2. **Own bar, native popup menus** – the bar fits, its menus don't, and the pointer can't move from one open menu to the next.
3. **Own bar and menus** – the menus lie over the page in a view of their own, as the page search does (ADR 0038). Costs a row of 28 px and our own keyboard handling.

## Decision
Option 3. The native bar stays hidden and only handles accelerators; Alt does nothing to it. The bar is on top of every window, except on macOS, whose system menu bar stays. Items run on what had the keyboard when the menu opened, the page or the chrome UI, as in a native menu. This supersedes ADR 0007's hidden bar; its `/menu` stays.

## Consequences
- Items that features add show up in the bar without extra code.
- The page view for a popup over the page is shared by features (`src/app/main/page-overlay.ts`, `src/app/renderer/PageOverlay.tsx`), each with a name and a channel of its own.
- Alt+letter doesn't open a menu; the bar is reached with Tab, the items with `/menu` too.
- If an Electron update stops accelerators of a hidden menu bar, `e2e/prompt.spec.ts` fails.
