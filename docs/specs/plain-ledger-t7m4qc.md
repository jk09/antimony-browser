# Feature Specification: Say "tab" instead of "stack"

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | One word for what is open: a tab holds pages |
| **Spec ID** | plain-ledger-t7m4qc |
| **Status** | Draft <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-30 20:25 +00:00 |
| **Last updated** | 2026-12-30 20:30 +00:00 |
| **Affected features** | stacks, agent, prompt, skills, history, import, welcome |
| **Target release** | 0.1.0 |
| **Related links** | [branching-trail-k4w9zp](./branching-trail-k4w9zp.md) (stacks), [keen-pennant-t5r8bn](./keen-pennant-t5r8bn.md) (Ctrl/Cmd+T, replaced here), [brisk-meadow-n5t8wc](./brisk-meadow-n5t8wc.md) (typed addresses) |

## 2. Summary

- **Problem statement:** The screen says "stack" and the assistant is told to say "tab" for the same thing, so its answers mix the two words.
- **Desired outcome:** The user reads one word for each thing, on the screen and in answers:
  - **Tab**: a collection of pages, with a name, a colour and an icon. Formerly "stack" or "tab stack".
  - **Page**: one visited page in a tab, shown in the page list or the breadcrumbs.
  - **Folder**: a group of tabs.

## 3. Background and Context

- **Motivation:** The request: "start consistently using 'tabs' INSTEAD OF 'stacks' and 'tab stacks'", where a tab is a collection of pages, and only a new tab leaves the current one.

## 5. Non-Goals

- Non-goal 1: Renaming the code: the `stacks` folder, `stacks.json`, the databases, IPC channels, menu item ids and CSS classes keep the name. Saved data depends on some of them, and in the code "tab" already is the live web view behind a stack.
- Non-goal 2: Rewriting older specs and ADRs.
- Non-goal 3: Changing layout, colours or icons.

## 7. Functional Requirements

1. Visible text, tooltips, screen reader labels, menu items, help, commands and messages say "tab" for a stack and "page" for a page in it.
2. The File menu's Focus Stack and Toggle Stacks become Focus Page List and Toggle Page List.
3. `/history-stacks` becomes `/history-tabs`; the old name still runs it and stays reserved.
4. The page of closed tabs counts pages, which it called tabs.
5. What the model reads (instructions, browser state, tool names, arguments and results, the prompts for summaries and topics) says "tab" and "page" only.
6. Saved macros with `new_stack`, `switch_stack` or `move_stack` steps keep working.
7. Ctrl/Cmd+T opens a new tab, like Ctrl/Cmd+N; New Page is gone from the File menu, and hints show Ctrl/Cmd+T.

## 11. Acceptance Criteria

- [x] The overview, page list, menu, tab history and `/history` show no "stack"
- [x] The instructions, tool definitions, commands and help contain no "stack", checked by a test
- [x] `/history-stacks lions` opens the tab history searching for "lions"
- [x] A macro saved with the old tool names loads and replays
- [x] Ctrl/Cmd+T opens a new tab and leaves the tab shown before as it was

## 12. Testing / Verification

- Automated test coverage: `src/features/agent/main/wording.test.ts`, `src/features/skills/main.test.ts`, `src/features/prompt/ui/Prompt.test.tsx`, `src/features/stacks/`, `e2e/stacks.spec.ts`
- Not covered: how a real Claude model words its answers; the tests use a fake one.

## 14. Changes during implementation

- `/help stack` still explains the tab, for anyone who knew the old word.
- From a tab's own window Ctrl/Cmd+T opens the new tab in the browser window, as Ctrl/Cmd+N does there.
