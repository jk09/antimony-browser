# Feature Specification: Stacks with a colour and an icon

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Each stack has a colour and an icon, a name without @, and a label that differs from a page's |
| **Spec ID** | tinted-pennant-c4x8rm |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-27 19:00 +00:00 |
| **Last updated** | 2026-12-27 19:10 +00:00 |
| **Affected features** | stacks, appearance, prompt |
| **Target release** | 0.1.0 |
| **Related links** | [paired-column-j6w3rk](./paired-column-j6w3rk.md) (the two columns) |

## 2. Summary

- **Problem statement:** In a list of 50 stacks every row looks the same, and like a page row; each name starts with an @ that says nothing.
- **Desired outcome:** A stack is found by its colour and icon, and nobody mistakes it for a page.

## 3. Background and Context

- **Motivation:** The request: "remove the @ from the tab stack names", "use slightly distinct visuals for tab stack label and tab label", "each tab stack should get its own color and icon by default (editable)".
- **Reading chosen:** The @ goes where a stack's name is shown. Typing `@name` in the prompt, the text a suggestion inserts, and the assistant's tools keep it: it marks a reference to a stack.
- **Related:** Restoring closed stacks is a separate change; it saves and restores `color` and `icon` with the stack.

## 4. Goals

- Goal 1: Tell stacks apart at a glance, also with 50 of them.
- Goal 2: Change a colour or icon in two clicks.

## 5. Non-Goals

- Non-goal 1: Choosing an icon from the pages' content, or using their favicons.
- Non-goal 2: Free colours or uploaded icons.
- Non-goal 3: Assistant tools for colours and icons.

## 6. User Stories

- As a user with many stacks, I want each to have its own colour and icon so that I find one without reading.

## 7. Functional Requirements

1. The stack list, its search, tooltips and labels, and the prompt's `@` suggestions show names without @. Searching the list for `@name` still finds the stack, and a stack dragged as text is still `@name`.
2. A stack row has an icon on a coloured tile and a semibold name. A page row keeps its dot, guide lines and regular text.
3. Every stack (new, imported, or from an older `stacks.json`) gets the least used of 8 colours and then the least used of 24 icons that no other stack has in that colour.
4. A click on the tile opens a picker for colour and icon. Each choice applies at once and is kept after a restart. Escape, Enter, or a click elsewhere closes it.

## 8. Non-Functional Requirements

- Security: New IPC `stacks:set-look` takes an open stack and a known colour and icon key.
- Privacy: `color` and `icon` are stored in `stacks.json`.
- Accessibility: Colours have 4.5:1 on every ground of the built-in themes, and are moved to it in generated ones; the tile is decoration beside the name. The picker is two radio groups, used with the arrow keys and Tab.

## 9. UX / UI Notes

- Edge cases: The picker stays inside the panel, as the page's view covers what is drawn over it. It works while the assistant runs.

## 10. Technical Notes

- Proposed approach: `Stack.color` and `Stack.icon` hold keys, never colour values. `shared/look.ts` validates them and gives defaults; `ui/StackBadge.tsx` draws them, `ui/LookPicker.tsx` changes them. The colours are `--stack-*` tokens, derived for generated themes in `themeProperties`.
- The file version stays 3: both fields are optional, and an unknown value is dropped rather than failing the file.

## 11. Acceptance Criteria

- [x] No stack name in the stack list or the `@` suggestions starts with @; `@name` in the prompt works as before
- [x] Stack rows have a coloured icon and a semibold name, page rows don't
- [x] 50 stacks have 50 different looks, neighbours differ in colour
- [x] A changed colour or icon is kept after a restart
- [x] Stack colours have at least 4.5:1 in light, dark and generated themes

## 12. Testing / Verification

- Manual test plan: Open the picker on the first and last visible row, in light and dark.
- Automated test coverage: `shared/look.test.ts`, `shared/stored.test.ts`, `main.test.ts`, `ui/StackColumns.test.tsx`, `styles.test.ts`, `theme.test.ts`, `e2e/stacks.spec.ts`

## 13. Rollout / Follow-up

- Follow-up work: The README's screenshots still show the old names.

## 14. Changes during implementation

- Written alongside the implementation from the request; review happens on the pull request.
