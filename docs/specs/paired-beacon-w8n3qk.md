# Feature Specification: A prompt in every window

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | A prompt and an assistant in every window |
| **Spec ID** | paired-beacon-w8n3qk |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-29 19:00 +00:00 |
| **Last updated** | 2026-12-29 19:15 +00:00 |
| **Affected features** | agent, prompt, stacks, navigation, skills, menu, link-summaries, passwords, history, appearance, feedback, welcome |
| **Target release** | 0.1.0 |
| **Related links** | [ADR 0036](../adr/0036-give-every-window-an-assistant-of-its-own.md), [second-lantern-p5t9wd](./second-lantern-p5t9wd.md) |

## 2. Summary

- **Problem statement:** Only the browser window has a prompt; Ctrl+Alt+B in another window opens or closes the panel there.
- **Desired outcome:** Every window has its own prompt, and the prompt's shortcuts act on the window in use.

## 3. Background and Context

- **Current behavior:** A stack's own window has its pages, an address bar and the page (ADR 0033).
- **Motivation:** The request: "when I open multiple windows I want every one of them to have its own LLM prompt. Now clicking Ctrl+Alt+B opens or closes the prompt in the primary window only". Its screenshot shows four windows on one screen, where the prompt's hint, model picker and send button are cut off.

## 4. Goals

- Goal 1: Ask about, and act on, the page of any window from that window.
- Goal 2: The prompt is usable in a window a quarter of a screen wide.

## 5. Non-Goals

- The overview and the browser's own pages in a stack's own window.
- Keeping conversations when a window closes or the browser restarts.
- Opening new-tab links in the window they are clicked in.

## 6. User Stories

- As a user, I want to ask in one window while an assistant works in another, so that the answers stay beside their pages.

## 7. Functional Requirements

1. Every window has the assistant panel with the page's title and address, a conversation of its own and the prompt. Several assistants can work at once.
2. Ctrl/Cmd+Alt+B, Ctrl/Cmd+L, Ctrl/Cmd+Alt+I, Ctrl/Cmd+I, Ctrl/Cmd+D and Ctrl/Cmd+Shift+D act on the window in use.
3. Questions, addresses, skills, macros and `/menu` items act on the page of the window they are typed in.
4. Settings (model, page and history access, theme), macros and what was typed before are shared by all windows.
5. `@name` in a window's prompt shows the stack there; one another window shows is brought to the front there instead. The assistant's `switch_stack` and `new_stack` show the stack in its own window.
6. `/history`, `/skills` and the other pages of the browser open in the browser window, which comes to the front. A note is written in the window of its page.
7. While a window's assistant works, moving its stack back is disabled. Closing the window stops the assistant.
8. Saved logins are filled, and new ones offered, in the window of their page.
9. The address bar of a stack's own window is gone: the panel shows the address.
10. In a narrow panel the model picker and the send button go to a line of their own and the examples wrap. A window down to 480 px wide shows all three columns.

## 8. Non-Functional Requirements

- Security: IPC stays sender-checked per window; web content gets nothing new. A window can't answer another one's approval.
- Privacy: nothing new is sent; each conversation is a CLI session of its own.
- Accessibility: focus goes to the prompt of the window in use.
- Platforms: the same everywhere.

## 9. UX / UI Notes

- A stack's own window opens as large as a new browser window (1280 × 800), to have room for the panel.

## 10. Technical Notes

- Proposed approach: ADR 0036.
- Dependencies: –

## 11. Acceptance Criteria

- [x] Ctrl+Alt+B pressed in a window shows or hides the panel of that window only.
- [x] Two windows hold two conversations, and each assistant drives its own page.
- [x] Skills act on their window's page; `/history` opens in the browser window.
- [x] A login sent in a stack's own window is offered there.
- [x] At 640 × 540 the prompt shows the whole hint, the model and the send button, without scroll bars.

## 12. Testing / Verification

- Automated test coverage: `agent/main.test.ts › gives each window an assistant…`, `prompt/main.test.ts › acts on the window with the focus…`, `stacks/main.test.ts › a stack in a window of its own`, `passwords/main.test.ts › fills and offers in the window of the page…`, `e2e/stacks.spec.ts › every window has a prompt…`.
- Manual test plan: Windows and macOS, where windows take the focus differently; two real runs at once.
- Regression considerations: the browser window's assistant, password filling, the System stack.

## 13. Rollout / Follow-up

- Follow-up work: new-tab links in the window they are clicked in, if wanted.

## 14. Changes during implementation

- Started before the spec was approved, as the owner asked for the change directly; the pull request is where to approve or change it.
