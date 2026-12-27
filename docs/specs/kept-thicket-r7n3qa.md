# Feature Specification: Stack history

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Closed stacks can be restored, and a page shows every page ever open in each stack |
| **Spec ID** | kept-thicket-r7n3qa |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-27 19:05 +00:00 |
| **Last updated** | 2026-12-27 19:15 +00:00 |
| **Affected features** | stacks, history, prompt |
| **Target release** | 0.1.0 |
| **Related links** | [joined-lookup-u4k9vd](./joined-lookup-u4k9vd.md) (thumbnails), [ADR 0028](../adr/0028-keep-every-stacks-pages-in-a-database-of-their-own.md) |

## 2. Summary

- **Problem statement:** Closing a stack loses it, and so does going past 50 stacks, which closes the least recently used one. Closing a page of a stack loses that page's place in the tree.
- **Desired outcome:** Every stack's pages are kept, a closed stack comes back as it was, and all of it can be looked through as pictures.

## 3. Background and Context

- **Motivation:** The request: "tab stack's history is recorded, so we can restore a closed tab stack and its state (the collection of all tabs that were ever open in that stack)" and "add a separate page for the tab stack history with visuals of all pages that were ever open, with thumbnails. Add it as an alternate view of the /history".

## 4. Goals

- Goal 1: Restore a closed stack with all pages ever open in it.
- Goal 2: See every page of every stack, open or closed, with its thumbnail.

## 5. Non-Goals

- Restoring scroll positions, form contents or Chromium's own back/forward list.
- An assistant tool for closed stacks.
- Stacks closed before this version: they were never recorded.

## 6. User Stories

- As a user, I want a stack I closed back, so that closing one is not a loss.
- As a user, I want to recognise a page I had open by its picture.

## 7. Functional Requirements

1. Every stack with a page is recorded: its fields and every page that was ever in its tree, with title, address, parent, first and last time. Closed and pruned pages stay in the record, marked closed.
2. Closing a stack (by the user, the assistant or the 50-stack limit) marks its record closed. A stack that only ever showed the home page is not kept.
3. Restore opens a closed stack on top of the list and makes it current at the page it was on. Its tree holds all recorded pages, the ones closed earlier included (at most 500, as in any stack). A name in use gets `-2`.
4. `/history-stacks [search]` and the **Stacks** view of `/history` open the stack history over the page area; **Pages** there leads back, keeping the search text.
5. It lists stacks, last used first, open and closed, and shows the selected stack's pages as cards with thumbnail, title and address. The search matches stack names and pages.
6. A card opens its page in its stack: a closed stack is restored at that page, a closed page of an open stack goes back into the tree.
7. A closed stack can be deleted from the stack history; its pages stay in browsing history.
8. Deleting a page from history removes it from the stack history. One that is still open stays until it is closed, unless it is visited again. `/history-clear` (with or without `all`) removes all closed stacks and pages.

## 8. Non-Functional Requirements

- Performance: only changed rows are written; thumbnails load when their card comes into view (a stack can have hundreds of pages).
- Reliability: records left open by a crash are closed at the next start, so those stacks can be restored. A database that can't be opened is moved aside.
- Security: IPC arguments are validated; restored records pass the same checks as `stacks.json`.
- Privacy: `userData/stack-history.sqlite` holds addresses and titles, like history. It holds no pictures: they come from history, which keeps none of pages with password or card fields. Nothing goes to a model.
- Accessibility: keyboard reachable lists and cards; Escape closes the page.
- Platforms: no differences.

## 9. UX / UI Notes

- User flow: `/history` → Stacks → pick a stack → Restore stack, or a card.
- Edge cases: opening and restoring are disabled while the assistant runs, like in the stack list.

## 10. Technical Notes

- Proposed approach: `stacks/main/archive.ts` (node:sqlite) compares each stack with what was last written whenever stacks change; `stacks/shared/recorded.ts` builds a stack from a record. history exports the page's key and picture, and reports deleted pages and adopted canonical addresses.
- Dependencies: `node:sqlite`, no npm package.

## 11. Acceptance Criteria

- [x] A closed stack is restored with all its pages, those closed before it included, at the page it was on
- [x] A stack closed by the 50-stack limit can be restored
- [x] The stack history shows open and closed stacks with the thumbnails of their pages
- [x] `/history` and the stack history lead to each other
- [x] A page deleted from history, and cleared history, are gone from the stack history
- [x] Closed stacks survive a restart

## 12. Testing / Verification

- Automated test coverage: `main/archive.test.ts`, `shared/recorded.test.ts`, `main.test.ts`, `ui/StackHistoryView.test.tsx`, `e2e/stacks.spec.ts`

## 13. Rollout / Follow-up

- Follow-up work: –

## 14. Changes during implementation

- Built on [tinted-pennant-c4x8rm](./tinted-pennant-c4x8rm.md), so that restored stacks keep their colour and icon and the page shows them.
