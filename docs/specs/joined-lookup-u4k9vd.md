# Feature Specification: One history search, and a picture for every page

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | History search finds pages by words and by meaning in one search; every visited page has a thumbnail |
| **Spec ID** | joined-lookup-u4k9vd |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-27 18:30 +00:00 |
| **Last updated** | 2026-12-27 18:32 +00:00 |
| **Affected features** | history, agent |
| **Target release** | 0.1.0 |
| **Related links** | PR #118; specs ember-ledger-h3x8vq, patient-archive-h6q2wn; ADRs 0023, 0024 (supersede parts of 0006, 0012) |

## 2. Summary

- **Problem statement:** The history search makes the user choose between Text and Meaning, and most rows of the list have an empty picture box.
- **Desired outcome:** One search without a switch, for the panel and the assistant. Every row has a picture, or the site's letter where none could be taken.

## 3. Background and Context

- **Current behavior:** Text follows typing; Meaning asks the model on Enter and replaces the list. Screenshots are taken only after 30 s of active time on a page.
- **Motivation:** user request, with a screenshot of a history list in which 7 of 10 rows have no picture.

## 4. Goals

- One search field, one result list.
- A thumbnail for every page that was on screen after loading.

## 5. Non-Goals

- Embeddings; asking the model while the user types.
- Pictures for pages visited before this change or imported (nothing to capture until they are visited again).
- Changing what Recall sends to the model.

## 6. User Stories

- As a user, I want to type what I remember and get the page, whether or not I remember its words.
- As a user, I want to recognise pages in my history by how they looked.

## 7. Functional Requirements

1. No Text / Meaning switch. Typing lists the pages that contain the words, without the model.
2. Enter shows the word matches at once, then merges in the pages the model finds related. Pages in both lists come first; word matches keep their snippet.
3. If the model fails, the word matches stay, with a notice. An answer for a query or filter that has changed is dropped.
4. A note or deletion refreshes the list, related pages included, without asking the model again.
5. `search_history` has no `mode`; it always runs the merged search.
6. A thumbnail (320 px) is taken 0.4 s after a page loads, or 3 s after a visit without a load, and refreshed at most daily; never for sensitive pages, never of a page that came next.
7. Without a picture the row shows the site's first letter.

## 8. Non-Functional Requirements

- Performance: typing stays local; one capture per page and day.
- Reliability: a version 1 database gains the `thumbnails` table and keeps its data.
- Security: no new IPC channel; `history:search` takes `related` instead of `mode`.
- Privacy: history goes to the model only on Enter or an assistant search; thumbnails never do. Clearing history or deleting a page removes them.
- Accessibility: the picture box stays `aria-hidden`.
- Platforms: all.

## 9. UX / UI Notes

- A hint in the filter row: `Enter also finds related pages`, and `Looking for related pages…` while the model works. The field's tooltip says what is sent.

## 10. Technical Notes

- `main/semantic.ts › mergeResults` (reciprocal rank fusion), `main/db.ts` schema version 2, `main.ts` `fullSearch`, `takeThumbnail`.
- Risks: an older build can't open a version 2 database (it starts an empty history and keeps the file aside).

## 11. Acceptance Criteria

- [x] The panel has one search: words while typing without the model, related pages merged on Enter – `history/ui/HistoryView.test.tsx`, `history/main.test.ts`.
- [x] Failures and changed queries leave the word matches – `history/ui/HistoryView.test.tsx`, `history/main.test.ts`.
- [x] `search_history` has no `mode` and returns merged results – `agent/main/tools.test.ts`, `history/main.test.ts`.
- [x] Briefly visited pages have a thumbnail, sensitive pages don't, and a version 1 database migrates – `history/main.test.ts`, `history/main/db.test.ts`, `e2e/history.spec.ts`.
- [x] `npm run check` and e2e pass.

## 12. Testing / Verification

- Manual test plan: visit a few pages for some seconds each, open `/history`, search by a word, then describe a page and press Enter.
- Automated test coverage: above. How well a real model picks related pages is not tested.

## 13. Rollout / Follow-up

- Rollout plan: no flag.
- Follow-up work: none planned.

## 14. Changes during implementation

- None.
