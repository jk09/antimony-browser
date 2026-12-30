# Feature Specification: Folders of stacks

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Stacks grouped in folders, and a folder opened as windows side by side |
| **Spec ID** | nested-orchard-g5w8kt |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-30 16:40 +00:00 |
| **Last updated** | 2026-12-30 17:00 +00:00 |
| **Affected features** | stacks, agent |
| **Target release** | 0.1.0 |
| **Related links** | [lofty-gallery-m7r2xd](./lofty-gallery-m7r2xd.md) (the overview), [paired-beacon-w8n3qk](./paired-beacon-w8n3qk.md) (windows), [ADR 0044](../adr/0044-place-a-folders-windows-ourselves.md) |

## 2. Summary

- **Problem statement:** Stacks are one flat list. What belongs together, such as four stacks about one topic, can't be kept together or read together.
- **Desired outcome:** Stacks lie in folders, folders in folders, as in a file system, and the stacks of one folder open side by side in windows with one action.

## 3. Background and Context

- **Motivation:** The request: "I want to be able to work with folders of stacks, since the common scenario is reading multiple units of content at the same time".
- **Reading chosen:** A stack stays the basic unit of content. A folder holds stacks and folders; a stack is in one folder or in none.

## 4. Goals

- Group stacks by hand or by asking the assistant.
- See the stacks flat, as before, or by folder like large thumbnails in the Windows File Explorer.
- Open a folder that holds only stacks as separate windows that share the screen.

## 5. Non-Goals

- Formatted answers of the assistant (spec clickable-heron-q4v7md, PR 183).
- Windows restored after a restart; closing all windows of a folder at once.
- Placing windows in a PowerToys FancyZones layout (see ADR 0044).

## 7. Functional Requirements

1. A folder has a name as typed (at most 60 characters, no `/`), unique in its folder whatever the case; a taken one gets " (2)". Folders are listed by name, before the stacks.
2. The overview has a flat view (as before; cards name their folder) and a folder view. The choice is kept. The folder view opens in the folder of the highlighted stack, so Ctrl+Tab, Enter switches to the stack used before in either view.
3. A folder card shows up to four pictures of the stacks inside it, at any depth. A click or Enter opens it; the path above the cards and Backspace lead back up.
4. By hand: drag cards onto a folder or onto the path; mark several with Ctrl+click or Ctrl+Space and they move together; **New folder** (Ctrl+Shift+N) takes the marked ones along; Ctrl+X and Ctrl+V move without a mouse. Folders rename (F2) and can be removed (Delete): what is inside moves up to where the folder was, and nothing closes.
5. A search finds stacks by their folders' names too, and folders by name.
6. A folder with stacks and no folders inside: Shift+Enter, Shift+click or its button opens each stack in a window of its own; the windows share the screen the browser window is on without overlapping. Stacks already in windows are placed with the others; doing it again tidies them up. At most 12 windows open, and no more than fit at 480 × 320; the button says how many. A window too narrow for the panels starts without them, so the page has room.
7. The assistant can see the folders, put stacks in a folder (made if missing), rename, move and remove folders, and open a folder in windows. None of it needs approval: nothing is closed and no address of its choosing is loaded.
8. A closed stack comes back to its folder if that still exists.

## 8. Non-Functional Requirements

- Reliability: a damaged folder in `stacks.json` is dropped, never the stacks.
- Security: new IPC only for the browser window's chrome UI, every argument checked.
- Privacy: folder names go to the model only with `list_stacks` (history access) or when it names one.
- Platforms: arranging on Windows makes up for the invisible resize border; can't be tested in the cloud.

## 11. Acceptance Criteria

- [x] Folders in folders can be made, renamed, filled, moved and removed by hand and by the assistant, and are there after a restart
- [x] The overview switches between the flat and the folder view and remembers which
- [x] A folder of stacks opens in windows that cover the screen's work area without overlapping
- [x] A folder can't be put into itself or a folder inside it
- [x] Removing a folder closes nothing

## 12. Testing / Verification

- Automated test coverage: `shared/folders.test.ts`, `shared/tiles.test.ts`, `main.test.ts › folders of stacks`, `ui/StackOverview.test.tsx › folders`, `agent/main/tools.test.ts › folders of stacks`, `e2e/stacks.spec.ts › stacks are grouped in folders…`
- Not testable here: Windows, several screens, a real model.

## 13. Rollout / Follow-up

- Reading the user's FancyZones layout, if the built-in arrangements aren't enough.

## 14. Changes during implementation

- Written and implemented in one go from the request; review happens on the pull request.
- Windows below 1200 px start without the page list, below 900 px also without the assistant: with both, a page in a quarter of a 1920 px screen was 280 px wide.
- `/history-clear all` also drops folders left without stacks, since their names tell what was read.
