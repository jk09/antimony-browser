# Feature Specification: Stacks on the left, assistant on the right

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | The stacks get a panel of their own on the left of the window; the assistant keeps the right; each has a shortcut that shows or hides it |
| **Spec ID** | twin-harbor-c4n8vy |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-27 12:37 +00:00 |
| **Last updated** | 2026-12-27 12:45 +00:00 |
| **Affected features** | stacks, prompt, navigation, welcome |
| **Target release** | 0.1.0 |
| **Related links** | [copper-beacon-k5r8tw](./copper-beacon-k5r8tw.md) (stack card), [amber-switch-b6t1qx](./amber-switch-b6t1qx.md) (Ctrl/Cmd+B), ADR 0008 |

## 2. Summary

- **Problem statement:** The stack tree and the conversation share the right panel, so the tree gets at most 8 lines (a real stack showed "366 more") and takes room from the conversation. They can only be hidden together.
- **Desired outcome:** Stacks on the left, prompt and conversation on the right, the page between them, each side shown or hidden on its own with VS Code's shortcuts.

## 3. Background and Context

- **Current behavior:** `StackHeader` fills the assistant panel's header; Ctrl/Cmd+B toggles that panel.
- **Motivation:** The request: "keep LLM prompt sidebar on the right side, but put the stacks/tabs on the left side, so that they do not overlap. Add key bindings similar to VS Code (or keep existing) so that both the left and right panel can be shown and hidden".

## 4. Goals

- Goal 1: The stacks and the conversation never compete for the same space.
- Goal 2: Each panel toggles from the keyboard, also while a page has focus.

## 5. Non-Goals

- Non-goal 1: Remembering the panels' widths or visibility across restarts (not done today either).
- Non-goal 2: Moving panels between sides, or a button bar for them.

## 6. User Stories

- As a user with long stacks, I want them in a full-height panel so that I see more pages at once.
- As a VS Code user, I want the same shortcuts for the left and right side bars so that I needn't learn new ones.

## 7. Functional Requirements

1. The stacks panel is docked on the left, 280 px wide, resizable from 200 to 600 px by dragging its edge or with ← →.
2. Ctrl/Cmd+B (VS Code: primary side bar) shows or hides the stacks. Focus stays where it is; if it was in the panel being hidden, the page gets it.
3. Ctrl/Cmd+Alt+B (VS Code: secondary side bar) shows or hides the assistant, with what Ctrl/Cmd+B did for it: showing focuses the prompt, hiding focuses the page, and it stays while an approval is pending.
4. Both are File menu items (Toggle Stacks, Toggle Assistant), act once per press and work with the page focused.
5. Ctrl/Cmd+E shows hidden stacks and focuses the tree. The other stack shortcuts work while the panel is hidden, without showing it.
6. The tree uses the panel's height; only longer ones collapse.
7. The assistant panel's header shows the page's title and URL.

## 8. Non-Functional Requirements

- Performance: Nothing new.
- Reliability: The page view follows every panel change, also in windows too narrow for both panels.
- Security: No new IPC channel; pages no longer receive Ctrl/Cmd+Alt+B.
- Privacy: Nothing new.
- Accessibility: Both panels are labelled landmarks, their edges keyboard-operable separators.
- Platforms: On Windows Ctrl+Alt is AltGr. Where a layout types a character with AltGr+B, typing it wins and the menu item toggles the assistant.

## 9. UX / UI Notes

- Edge cases: With the stacks hidden, Ctrl+Tab switches without showing the list, as it did with the assistant hidden.

## 10. Technical Notes

- Proposed approach: `StacksPanel` wraps `StackHeader`; `toggle-panel` joins the stack commands. `PageArea` also watches the panels beside it, because a panel can move it without resizing it.
- Dependencies: –

## 11. Acceptance Criteria

- [x] Stacks left, page in the middle, assistant right; no stack UI in the assistant panel
- [x] Ctrl/Cmd+B toggles only the stacks, Ctrl/Cmd+Alt+B only the assistant, from the page and the chrome UI, once per press
- [x] The page view is flush with whichever panels are shown, and fills the window when both are hidden
- [x] Ctrl/Cmd+E brings hidden stacks back with the active page focused
- [x] Typing a character with AltGr+B isn't caught
- [x] The welcome page and docs name the new shortcuts

## 12. Testing / Verification

- Manual test plan: Hide and show each panel on Windows with a page focused; try Ctrl+Alt+B on the keyboard layout in use.
- Automated test coverage: `StacksPanel.test.tsx`, `StackHeader.test.tsx`, `keys.test.ts`, both `main.test.ts`, `App.test.tsx`; `e2e/prompt.spec.ts`
- Regression considerations: Ctrl/Cmd+B used to hide the assistant.

## 13. Rollout / Follow-up

- Follow-up work: Retake the README's other screenshots, which still show the tree on the right.

## 14. Changes during implementation

- Written and implemented in one go from the request above; review happens on the pull request.
