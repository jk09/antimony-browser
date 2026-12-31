# Feature Specification: Prompt with its context on top and a model menu

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | The prompt shows what a request takes along as removable items, adds to it with + or by drag and drop, and names its model in a nested menu |
| **Spec ID** | framed-basket-w4t9kc |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-31 13:55 +00:00 |
| **Last updated** | 2026-12-31 14:45 +00:00 |
| **Affected features** | prompt, agent, history, stacks, feedback, welcome |
| **Target release** | – |
| **Related links** | PR #204, ADR 0004, ADR 0015, ADR 0050 |

**Status definitions:**
- **Draft:** The spec is being written or reviewed. The scope may still change.
- **Active:** The spec is approved and being implemented.
- **Done:** The feature is shipped. Record any changes from the spec in section 14.

## 2. Summary

- **Problem statement:** The row under the prompt mixes a feedback button and a page-access switch with what a request needs, and + takes images only. The model's maker isn't named, and the card doesn't show that it has the keyboard.
- **Desired outcome:** Everything a request takes along is listed at the top of the prompt, each item removable; the page on screen is one of them.

## 3. Background and Context

- **Current behavior:** Page access is a labelled switch, images are chips, the model is a flat select.
- **Motivation:** The owner's request of 2026-12-31.

## 4. Goals

- One place, +, to add the page on screen, files and other pages; the same by drag and drop.
- The model in use is always named, with its maker.

## 5. Non-Goals

- Models other than Claude's through the CLI, or newer versions of them.
- Office documents; reading a page that was never visited.
- Removing `/feedback`, `/page-access` or `/settings page-access`.

## 6. User Stories

- As a user, I want to see what the assistant gets, and take something out with one click.
- As a user, I want to drop a file, a link or a page of a tab into the prompt.

## 7. Functional Requirements

1. The feedback button is gone; `/feedback <text>` stays.
2. The "Page access" button is gone. + → This page turns page access on. While it is on, the item "This page" with the page's title leads the context; its × turns it off. It stays after a request and follows the page on screen.
3. + → Files… takes images (5 MB), PDFs (10 MB) and UTF-8 text files (200,000 characters); others are refused with the reason. At most 10 items besides This page.
4. + lists the other open pages by tab, with a search field. A picked page goes along with the text history has of it; without any (never visited, private) the assistant gets the address and title and is told so.
5. Files, links and pages dragged from the tab's list or the breadcrumbs can be dropped on the prompt, which shows that it takes them. The page on screen becomes This page. Dropped text goes into the input.
6. Files and other pages leave the context once the request is sent.
7. The model button names maker and model ("Claude Sonnet 5.5"); its menu nests the models under Claude, whose group is open while one of its models is in use.
8. The card has 12 px corners, and a frame in the focus colour while something in it has the keyboard.

## 8. Non-Functional Requirements

- Security: page text added to a request is untrusted, and the assistant then needs approval to leave the site, as after reading a page. Main validates each item.
- Privacy: a page's text leaves the computer only when the user adds it. Private pages have none stored.
- Accessibility: both popups work with ↑, ↓, Enter and Escape, which returns to the input.

## 9. UX / UI Notes

- Popups stay inside the panel: the page's view covers what is drawn beside it.

## 10. Technical Notes

- Process split: the UI sends `{ kind: 'page', name, url }`; main looks up the text (`providePageText`). No new IPC channel.
- Risks / unknowns: PDFs go to the CLI as a `document` block; the tests use a fake CLI.

## 11. Acceptance Criteria

- [x] No feedback or page-access button; + → This page and its × switch page access.
- [x] A page picked with + reaches the model with its text, marked untrusted.
- [x] Files, links and pages can be dropped; unsupported files say why.
- [x] The model menu offers Haiku, Sonnet and Opus under Claude.
- [x] The corners are rounded and the focused prompt has a frame, in light and dark.

## 12. Testing / Verification

- Automated test coverage: `Prompt.test.tsx`, `page-drag.test.ts`, `agent.test.ts`, `history/main.test.ts`, `e2e/prompt.spec.ts`.
- Not covered: a real Claude CLI, and dragging a link out of a web page or a file from the desktop.

## 13. Rollout / Follow-up

- Follow-up work: the design system's prompt component needs the same change.

## 14. Changes during implementation

None.
