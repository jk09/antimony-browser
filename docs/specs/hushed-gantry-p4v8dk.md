# Feature Specification: Mute button in the ribbon

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | A ribbon button that mutes all pages, with a list to mute or unmute each one |
| **Spec ID** | hushed-gantry-p4v8dk |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-31 13:20 +00:00 |
| **Last updated** | 2026-12-31 13:32 +00:00 |
| **Affected features** | menu, stacks, agent, navigation |
| **Target release** | 0.1.0 |
| **Related links** | [quiet-speaker-m8v3tz](./quiet-speaker-m8v3tz.md) (mute per tab), [bright-gantry-w3n7kt](./bright-gantry-w3n7kt.md) (the ribbon), ADR 0046, ADR 0047 |

## 2. Summary

- **Problem statement:** Silence takes finding and muting each tab that plays, one by one.
- **Desired outcome:** One click in the ribbon mutes everything, and a list beside it mutes or unmutes single pages.

## 3. Background and Context

- **Motivation:** The request: "add a top level button into the ribbon which: mutes all pages; shows the list of all pages which are non - mute and enables selective mute/unmute for them".
- **Reading chosen:** A split button, as in Office: the speaker mutes all, the arrow beside it opens the list. The list has every page that is loaded, those playing sound first; muted ones stay in it, so they can be unmuted.
- **Current behavior:** Sound belongs to a tab (its web contents), which shows one page at a time. A tab not opened since the start has no page loaded and can't play.

## 5. Non-Goals

- Muting pages opened later, or remembering mute after a restart.
- A shortcut.

## 7. Functional Requirements

1. The speaker mutes every loaded page, in all windows. Once all are muted it is marked and unmutes them all. It is dimmed while no page is loaded.
2. The arrow opens the list over the page, like a folder: the page's title, its tab, and whether it plays, is silent or is muted. A click on a row toggles it and leaves the list open.
3. Pages playing sound come first, apart from the others. Rows keep their place while the list is open.
4. The button and an open list follow changes made elsewhere.
5. Every window has both and sees every page; so does macOS.
6. The assistant has `mute_pages` (all, or one tab), calling the same function, and `list_tabs` tells which tabs play or are muted.
7. The ribbon still fits a window of 480 px.

## 8. Non-Functional Requirements

- Security: `stacks:sound` and `stacks:mute-all` are new and answer the chrome UI only; `stacks:set-muted` in a tab's own window now takes any open tab, not only its own. Web content gains nothing.
- Privacy: nothing stored. The assistant learns which tabs play only from `list_tabs`, which needs history access.
- Accessibility: rows are `menuitemcheckbox`, checked while the page is muted; the keys are those of the folders.

## 11. Acceptance Criteria

- [x] One click mutes every loaded page, the next unmutes them
- [x] The list mutes and unmutes single pages and stays open
- [x] Playing pages come first and rows don't jump
- [x] It works from a tab's own window
- [x] The assistant's `mute_pages` mutes all or one tab
- [x] Everything fits at 1000, 620 and 480 px
- [x] Light and dark look right (screenshots)
- [ ] Tried on Windows and macOS (left to the owner)

## 12. Testing / Verification

- Automated test coverage: `src/features/menu/ui/Ribbon.test.tsx`, `src/features/stacks/main.test.ts`, `src/features/agent/main/tools.test.ts`, `e2e/menu.spec.ts`

## 14. Changes during implementation

- Built before the spec was approved, since all of it can be undone; approved by merging [PR 200](https://github.com/jk09/antimony-browser/pull/200).
- On request (2026-12-31, after the merge) the list shows only pages that play sound, muted or not, in the order of the tabs, instead of every loaded page with the playing ones first. Chromium reports a muted page as playing, so it can be unmuted there. This replaces requirement 3 and the reading in section 3.
- On request (2026-12-31) the speaker has three states: a page plays, muted (some page is muted and none is heard), or neither. A click mutes all, in the muted state it unmutes all. The list's rows are playing or muted; a page that stops leaves it.
- A playing video was missing from the list on Windows. The cause wasn't reproduced on Linux, where Chromium reports every kind of playback tried. Besides Chromium's report, the page's own players are now read while one plays (navigation). Players in frames still depend on Chromium's report.
- On request (2026-12-31) the row of speakers beside the tab's name, one for each other tab with sound, is gone: muting everything filled it with one per tab. The ribbon's list and the overview's cards have those tabs' sound; the current page keeps its own speaker.
- The ribbon's narrow layouts start at 660 instead of 600 px, and buttons are 25 px wide below 520 px, to make room.
