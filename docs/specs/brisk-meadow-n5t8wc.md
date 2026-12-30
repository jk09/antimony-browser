# Feature Specification: A typed address opens in a new stack

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | An address typed in the prompt opens its page in a new stack |
| **Spec ID** | brisk-meadow-n5t8wc |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-30 15:15 +00:00 |
| **Last updated** | 2026-12-30 15:15 +00:00 |
| **Affected features** | stacks, prompt, agent (its help text) |
| **Target release** | 0.1.0 |
| **Related links** | [branching-trail-k4w9zp](./branching-trail-k4w9zp.md) (stacks), [paired-beacon-w8n3qk](./paired-beacon-w8n3qk.md) (a prompt per window) |

## 2. Summary

- **Problem statement:** An address typed in the prompt became a branch under the page shown, though it usually starts something unrelated.
- **Desired outcome:** The page opens in a stack of its own; the stack shown before keeps its pages and its place.

## 3. Background and Context

- **Motivation:** The request: "a page opened by a direct URL input into the LLM prompt open itself in a new tab stack".
- **Reading chosen:** Every address entered in the prompt, also one picked from its suggestions or entered in the field of view. A stack that was just opened and shows only the home page takes the address itself, so Ctrl/Cmd+N and an address don't make two stacks.

## 5. Non-Goals

- Non-goal 1: The assistant's `navigate`, macros, pages opened from history, Recall, the map or the conversation, and Ctrl/Cmd+T: they stay in the current stack.
- Non-goal 2: Switching to a stack that already has the address open.

## 7. Functional Requirements

1. An address entered in the prompt opens in a new stack on top of the order, which is shown with the keyboard in its page.
2. The stack shown before keeps its pages, its current page and its live tab.
3. A stack without a page, or with nothing but the home page it opened at, takes the address instead.
4. In a stack's own window the new stack is shown there; the one shown before goes back among the others.
5. From one of the browser's own pages, the new stack is shown and the System stack stays open.

## 8. Non-Functional Requirements

- Security: one new IPC channel, `stacks:open-address` (UI → main); main accepts only http(s) URLs.

## 11. Acceptance Criteria

- [x] A typed address opens in a new stack, and `@name` goes back to the one before with all its pages
- [x] After Ctrl/Cmd+N the address goes into the new stack
- [x] It works the same in a stack's own window
- [x] Anything but an http(s) URL is refused in main

## 12. Testing / Verification

- Automated test coverage: `src/features/stacks/main.test.ts`, `src/features/prompt/ui/Prompt.test.tsx`, `e2e/stacks.spec.ts`

## 14. Changes during implementation

- Written and implemented in one go from the request; review happens on the pull request.
