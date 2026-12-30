# Feature Specification: The translation as a page of its own

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | The translation as a page of its own |
| **Spec ID** | paper-twin-v4n8qs |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-30 14:15 +00:00 |
| **Last updated** | 2026-12-30 14:56 +00:00 |
| **Affected features** | translate, stacks, history, agent, skills |
| **Target release** | 0.1.0 |
| **Related links** | [ADR 0040](../adr/0040-give-a-translation-a-page-of-its-own.md), [borrowed-tongue-r6k2wm](./borrowed-tongue-r6k2wm.md) |

## 2. Summary

- **Problem statement:** `/translate` changes the open page, so the original is gone until another command brings it back.
- **Desired outcome:** The translation is a new page after the original, and going back shows the original.

## 3. Background and Context

- **Current behavior:** The text is replaced in place; `/translate original` restores it.
- **Motivation:** The request: "the /translate skill should open a new page with the translated text, so that we can navigate back to the original text".

## 4. Goals

- Goal 1: Original and translation are two pages of the stack, with back and forward between them.

## 5. Non-Goals

- Original and translation side by side.
- Keeping translations after the browser closes.
- Translating the pages that the translation links to.

## 6. User Stories

- As a reader, I want to go back from a translation to the original, so that I can check a sentence.

## 7. Functional Requirements

1. `/translate Slovak` opens the translation as a child of the current page, titled "<title> (Slovak)", as soon as its first text is there. A run that fails before that leaves no page.
2. Back, the tab list, the breadcrumbs and `/translate original` show the original, where it was scrolled to.
3. Forward, reload and coming back from another page show the translation again, without the model.
4. `/translate` on a translation goes on with the text still missing; with another language it opens another page.
5. Links to a part of the page stay in the translation; other links open the original of their page, under the translation.
6. After a restart the translation's page shows the original text until `/translate` is repeated.

## 8. Non-Functional Requirements

- Performance: the page isn't loaded again for its translation or for going back.
- Security: a translated address, which any page can link to, never asks the model by itself.
- Privacy: translations are kept in memory only. History keeps the original's text and picture.

## 9. UX / UI Notes

- Edge cases: going back while the page is being translated ends the run; the same command goes on.

## 10. Technical Notes

- Proposed approach: a second session history entry of the same document, marked in the address's fragment (ADR 0040).
- Process split: no IPC of its own.
- Dependencies: navigation (`getTabs`).

## 11. Acceptance Criteria

- [x] The translation is a page under its original in the tab list; back shows the original as it was.
- [x] Forward, reload and back from a link show the translation without a model request.
- [x] A link to a part of the page stays in the translation.
- [x] A failed run leaves no page behind.

## 12. Testing / Verification

- Automated test coverage: `translate/**/*.test.ts`, `stacks/shared/tree.test.ts › a translated page`, `src/shared/translated-url.test.ts`, `e2e/translate.spec.ts`. The model is a stand-in there.
- Manual test plan: a news article with a real model.

## 13. Rollout / Follow-up

- Follow-up work: keep translations across restarts, if wanted.

## 14. Changes during implementation

- Built before the spec was approved, since all of it can be undone.
- Approved by merging [PR 169](https://github.com/jk09/antimony-browser/pull/169). Not yet tried with a real model.
- Fixed after the merge ([PR 172](https://github.com/jk09/antimony-browser/pull/172)): requirement 3 failed in the tab open at startup, which was not followed.
