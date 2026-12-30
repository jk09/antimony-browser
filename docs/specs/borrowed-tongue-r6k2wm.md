# Feature Specification: Page translation

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Page translation |
| **Spec ID** | borrowed-tongue-r6k2wm |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-30 13:50 +00:00 |
| **Last updated** | 2026-12-30 13:57 +00:00 |
| **Affected features** | translate (new), agent, skills, prompt |
| **Target release** | 0.1.0 |
| **Related links** | [ADR 0039](../adr/0039-translate-pages-in-place-with-the-selected-model.md) |

## 2. Summary

- **Problem statement:** A page in a language the user doesn't read is of no use in Antimony; other browsers translate it.
- **Desired outcome:** `/translate` shows the open page in the user's language, with its look and links as they are.

## 3. Background and Context

- **Current behavior:** The assistant can write a translation of a page into the conversation, without the page's pictures, links and layout.
- **Motivation:** The request: "add skill for page translation".

## 4. Goals

- Goal 1: Translate the visible text of any page in place, into any language the model knows.
- Goal 2: Bring the original back at once.

## 5. Non-Goals

- Translating by itself, for a site or for the next pages of a tab.
- Text in pictures, embedded frames, form fields, tooltips and the page's title; the reading direction of the page.
- Translation without the Claude CLI.

## 6. User Stories

- As a reader, I want a foreign page in my language, so that I can use it as it is.

## 7. Functional Requirements

1. `/translate [language]` translates the page; without a language, into the browser's language (ADR 0029).
2. `/translate original` brings the original text back, without the model.
3. The assistant does the same when asked in plain words ("translate this page into German").
4. Links, pictures and layout stay; code stays as it is.
5. The text in view and below it comes first, and the page fills in while the rest is translated.
6. One run translates up to 60,000 characters; the same command goes on from there, also with text the page added meanwhile.
7. Text whose translation doesn't fit the page's structure is asked for once more, then stays in the original; the result says how many.
8. Stop, a failed request or another page end the run; what is translated stays.

## 8. Non-Functional Requirements

- Performance: four requests at a time, about 3,000 characters each.
- Security: page text is untrusted for the model; its answer is put in as text, never as HTML.
- Privacy: page access must be on, as for every tool that sends page content to the model. Nothing is stored.
- Accessibility: works from the keyboard, as every skill.
- Platforms: no differences.

## 9. UX / UI Notes

- User flow: type `/translate German`; the conversation shows the step and then one line with the result and the way back.
- Edge cases: the viewer (F9) shows the translated text; find in page finds it.

## 10. Technical Notes

- Proposed approach: fixed scripts in isolated world 1006 read and change text nodes; main asks agent's `complete` (ADR 0039).
- Process split: no IPC of its own; runs through `skills:run` or the assistant.
- Dependencies: agent (`complete`, `provideTranslator`).

## 11. Acceptance Criteria

- [x] `/translate Slovak` replaces the page's text in place, on a page with the strictest content security policy; links still work.
- [x] `/translate original` gives the page back as it was.
- [x] Without page access it says how to turn it on, and sends nothing.
- [x] The viewer shows the translation.
- [ ] Translations by a real model read well and keep the links on the right words.

## 12. Testing / Verification

- Automated test coverage: `translate/**/*.test.ts`, `agent/main/agent.test.ts › translate_page`, `skills/main.test.ts › runs /translate…`, `e2e/translate.spec.ts`. The model is a stand-in there.
- Manual test plan: a news article and a long documentation page with a real model.

## 13. Rollout / Follow-up

- Follow-up work: offer the translation when a page is in another language; keep it on while following links.

## 14. Changes during implementation

- Built before the spec was approved, since all of it can be undone; approved by merging [PR 166](https://github.com/jk09/antimony-browser/pull/166). Not yet tried with a real model.
