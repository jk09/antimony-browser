# Feature Specification: Tab icons from the root page

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | A tab shows the icon of its root page |
| **Spec ID** | rooted-emblem-c5v8qn |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-31 12:55 +00:00 |
| **Last updated** | 2026-12-31 13:05 +00:00 |
| **Affected features** | stacks, navigation |
| **Target release** | 0.1.0 |
| **Related links** | [tinted-pennant-c4x8rm](./tinted-pennant-c4x8rm.md) (colours and icons; this reverses its first non-goal), [ADR 0048](../adr/0048-show-each-sites-own-icon-decoded-in-its-page.md) |

## 2. Summary

- **Problem statement:** A tab's icon is the next free one of a fixed set: a newspaper gets a drop.
- **Desired outcome:** The icon shows which site the tab started at.

## 3. Background and Context

- **Motivation:** The request: "The tab icons should not be randomly chosen from the fixed collection as is the case now, rather, they should be based on the root page itself. Use metadata or the page content information", with a picture of a site's logo as the wanted icon.
- **Reading chosen:** The icon the page names in its metadata, as other browsers show it. The colour stays, as a frame, since it was asked for earlier and tells two tabs of one site apart. Picking an icon by hand stays possible.

## 4. Goals

- Goal 1: Recognise a tab by its site.
- Goal 2: Never an icon that has nothing to do with the page, unless the user picked it.

## 5. Non-Goals

- Non-goal 1: Icons of single pages in the page list.
- Non-goal 2: Taking the tab's colour from the site.
- Non-goal 3: Icons chosen or drawn by a model.

## 6. User Stories

- As a user with many tabs, I want each to carry its site's icon so that I find one without reading.

## 7. Functional Requirements

1. A tab shows the icon of the page it is named after: its root, or the first page opened from the home page.
2. Pages opened from the root don't change it.
3. Without an icon, the tab shows the first letter of its site on its colour.
4. The icon is kept after a restart, and for closed tabs.
5. The picker's first choice is the site's icon (or letter); the fixed icons can still be picked, and the choice stays.

## 8. Non-Functional Requirements

- Performance: One small request per loaded page; a page that keeps changing its icon is read once.
- Security: Icons are strangers' files, decoded only in the page's sandboxed process (ADR 0048).
- Privacy: Fetched without cookies; stored with the tab, and gone with it when history is cleared.
- Accessibility: The badge stays decoration beside the tab's name.

## 9. UX / UI Notes

- Visual considerations: The icon lies on white, as most are drawn for; a see-through white one gets a dark ground.
- Edge cases: A new tab without a page shows a globe.

## 10. Technical Notes

- Process split: navigation's `followIcon` reports an `icon` page event; stacks' `SiteIcons` decides which stack shows it.
- Stored fields: `siteIcon` and `ownIcon`. The old `icon` is ignored, as it can't be told whether it was given or picked.

## 11. Acceptance Criteria

- [x] A tab shows its root page's icon, from the page's metadata or `/favicon.ico`
- [x] Following a link to another site keeps it
- [x] A site without an icon shows its letter
- [x] The icon is there after a restart
- [x] A picked icon wins until the site's is chosen again

## 12. Testing / Verification

- Automated test coverage: `navigation/main/page-icon.test.ts`, `navigation/shared/icon-scripts.test.ts`, `stacks/shared/look.test.ts`, `stacks/main.test.ts`, `e2e/stacks.spec.ts`
- Manual test plan: Open a few well-known sites; the tests use sites of their own only.

## 13. Rollout / Follow-up

- Icons picked by hand before this change have to be picked again.

## 14. Changes during implementation

- Written alongside the implementation from the request; review happens on the pull request.
