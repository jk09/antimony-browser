# 0044. Place a folder's windows ourselves, in the shapes of snap layouts

- Status: Proposed
- Date: 2026-12-30
- Features: stacks
- Spec: nested-orchard-g5w8kt

## Context
A folder's stacks open in windows side by side. The owner asked for the operating system's own facilities to position them (snap layouts, zones). Windows offers snap layouts to the user only: the maximize button's menu, Win+Z, Win+arrows, dragging. [Microsoft's documentation](https://learn.microsoft.com/windows/apps/desktop/modernize/ui/apply-snap-layout-menu) covers how an app shows that menu, not a way to put a window into a zone. PowerToys FancyZones has a [command line](https://learn.microsoft.com/windows/powertoys/fancyzones#command-line-reference), which applies a layout to a screen but doesn't put a window in a zone. Electron offers neither.

## Options considered
1. **Set the windows' bounds, in the shapes snap layouts have** – works on every system, needs nothing installed; Windows doesn't know the windows as a snap group.
2. **Simulate Win+arrow keys** – real snapping, but it needs a native module or a script, races with the user's keys and Snap Assist, and reaches quarters at most.
3. **Read FancyZones' layout files and set bounds from them** – the user's own zones, but an undocumented format and only with PowerToys installed.

## Decision
Option 1. `shared/tiles.ts` divides the work area of the browser window's screen: two halves, three columns (on a narrower screen a half and two quarters), four quarters, then rows and columns; at most as many windows as fit at their smallest size. On Windows each window is made larger by its invisible resize border, measured on the window itself, so that no gaps show.

## Consequences
- The windows stay normal ones: Win+Z, Win+arrows, dragging to an edge and FancyZones work on them afterwards.
- No snap group in the taskbar, and dragging the edge between two windows doesn't resize both.
- Option 3 can be added later in place of `tiles`, without changing anything else.
