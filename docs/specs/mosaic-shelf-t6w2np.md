# Feature Specification: Stack history as squares

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | The stack history shows each stack as a square with thumbnails, name, number of tabs and a short summary |
| **Spec ID** | mosaic-shelf-t6w2np |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-28 18:55 +00:00 |
| **Last updated** | 2026-12-28 19:00 +00:00 |
| **Affected features** | stacks |
| **Target release** | 0.1.0 |
| **Related links** | [kept-thicket-r7n3qa](./kept-thicket-r7n3qa.md) (the stack history), [ADR 0030](../adr/0030-write-stack-summaries-only-when-asked.md) |

## 2. Summary

- **Problem statement:** The stack history is a narrow list of names beside the pages of one stack. With 50 stacks, finding the right one means clicking through them.
- **Desired outcome:** All stacks are recognisable at a glance, by picture and by what they were about.

## 3. Background and Context

- **Motivation:** The request: "Change the visuals of the history of the tab stacks. Display a list of squares, each of which represents a stack, and displays few thumbnails, the stack name, number of tabs, and a short summary".

## 4. Goals

- Goal 1: One square per stack with a few thumbnails, its name, its number of tabs and a short summary.
- Goal 2: Everything the page could do before is still there.

## 5. Non-Goals

- Changing how pages are shown inside a stack, or the Pages view of `/history`.
- Summaries written without being asked for.

## 6. User Stories

- As a user, I want to recognise an old stack by its pictures and summary, so that I needn't open each one.

## 7. Functional Requirements

1. The Stacks view shows a grid of squares, one per stack, last used first, open and closed.
2. A square shows up to four thumbnails (the most recently visited pages that have one; the letter of the site fills in for the rest), the stack's colour and icon, its name, the number of tabs ever open in it, whether it is open or when it was closed, and a summary.
3. Without a written summary the square names the stack's first pages, for example "Polyhedron, Platonic solid, Dehn invariant and 4 more". That is made on the computer.
4. **Write summaries** asks the selected model for one sentence per shown stack that has none or whose number of tabs changed since, at most 60 stacks a click. It says how many. The squares fill in as answers arrive.
5. A click on a square shows that stack's pages in place of the grid, with Restore stack (or Switch to stack), Delete and a way back.
6. The search filters the squares; typing in it returns to them.
7. Escape goes from a stack back to the squares, and from there closes the page.

## 8. Non-Functional Requirements

- Performance: a square's thumbnails load when it comes near the visible area; the grid works with 50 stacks and more, one of them with 375 pages.
- Security: IPC arguments are validated; page titles go to the model as untrusted data and its answer is shown as text.
- Privacy: only on the click, the names of the stacks, and titles and sites of up to 30 pages each, go to the selected model; never addresses, pictures or pages deleted from history. A stored summary goes with its stack, when history is cleared and when one of its pages is deleted.
- Accessibility: squares are buttons with the name, number of tabs, state and summary as their text; focus moves into a stack and back to its square.
- Platforms: no differences.

## 9. UX / UI Notes

- User flow: `/history` → Stacks → square → Restore stack, or a page.
- Edge cases: opening and restoring stay disabled while the assistant runs; looking through squares doesn't.

## 10. Technical Notes

- Proposed approach: `stack-history.sqlite` schema 2 adds a `summaries` table. `stacks:history-covers` picks the thumbnails, `stacks:summarize-history` writes summaries through agent's `complete`.
- Dependencies: –

## 11. Acceptance Criteria

- [x] Every stack is a square with thumbnails, name, number of tabs, state and summary
- [x] A square opens its stack's pages, from which it can be restored, and Back returns to the squares
- [x] Write summaries fills the squares, and nothing is sent before the click
- [x] Summaries are kept over a restart and go with deleted pages, deleted stacks and cleared history
- [x] A stack history written by the previous version opens with all its stacks

## 12. Testing / Verification

- Automated test coverage: `main/archive.test.ts`, `main/summarize.test.ts`, `shared/summary.test.ts`, `main.test.ts`, `ui/StackHistoryView.test.tsx`, `e2e/stacks.spec.ts`

## 13. Rollout / Follow-up

- Follow-up work: –

## 14. Changes during implementation

- –
