# Feature Specification: Formatted answers with links

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | The assistant's answers are formatted, and the pages they name can be clicked |
| **Spec ID** | clickable-heron-q4v7md |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-30 16:12 +00:00 |
| **Last updated** | 2026-12-30 16:12 +00:00 |
| **Affected features** | agent |
| **Target release** | 0.1.0 |
| **Related links** | [ADR 0043](../adr/0043-draw-answers-from-marked-tokens.md) |

## 2. Summary

- **Problem statement:** Asked for all pages about a topic, the assistant answered with raw Markdown (`- **@stack-name**`), and nothing in it could be clicked.
- **Desired outcome:** Lists, bold, tables and links look like that, and a click on a stack or page goes there.

## 3. Background and Context

- **Motivation:** The request: "the result should be formatted. Use raw Markdown output and visualize it properly, also with clickable links when needed".
- **Reading chosen:** A named open stack or page switches to it; a page that isn't open, such as one from the history, loads in the current stack, like the links of `/link-summaries`.

## 5. Non-Goals

- Non-goal 1: Moving the pages of an answer into a new stack, and pinning pages (specs of their own).
- Non-goal 2: Formatting help, notices and the user's own messages.

## 7. Functional Requirements

1. Answers show headings, lists, bold, italics, code, quotes, tables and links formatted; a single line break stays one.
2. `@stack`, `@stack/ref`, `[title](@stack)` and `[title](@stack/ref)` are links while that stack or page is open, and plain text otherwise.
3. A web address goes to the page that has it open, else loads in the page view. Its site is shown after it unless its words already say it.
4. Links wait while the assistant works.
5. A line that is only a `/command` stays a button that puts it in the prompt.
6. The model is told how to write pages, and to list pages one per line, link first.
7. `answerRefs(text)` gives the stacks, pages and addresses an answer names, in reading order, each once.

## 8. Non-Functional Requirements

- Security: the Markdown is untrusted. No HTML, no loaded images, no other schemes than http(s); no new IPC channel.
- Accessibility: links and buttons are reachable by keyboard and show their target as a tooltip.

## 11. Acceptance Criteria

- [x] The example from the request shows a list with bold, clickable stacks and no Markdown characters
- [x] A click on a stack or an open page goes there; a click on another address loads it in the page view
- [x] Names of stacks and pages that aren't open are plain text, also once they close
- [x] HTML and `javascript:` or `file:` links in an answer do nothing; an image isn't loaded, only its words are shown, as a link
- [ ] A real model writes pages as links (tests use a fake one)

## 12. Testing / Verification

- Automated test coverage: `src/features/agent/shared/answer.test.ts`, `src/features/agent/ui/Conversation.test.tsx`, `e2e/prompt.spec.ts`
- Manual test plan: ask "show all pages related to …" with pages open and in the history, and click each kind of link.

## 14. Changes during implementation

- Written and implemented in one go from the request; review happens on the pull request.
- The tools gave the model history addresses cut at 300 characters, which would make broken links; they are now cut at 1000, and an address that was cut is not a link.
