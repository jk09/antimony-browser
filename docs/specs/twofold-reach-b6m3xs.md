# Feature Specification: Bookmarks, notes and page controls for the assistant

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Bookmarks and notes by asking, page navigation out of the prompt |
| **Spec ID** | twofold-reach-b6m3xs |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-31 09:30 +00:00 |
| **Last updated** | 2026-12-31 09:45 +00:00 |
| **Affected features** | agent, history, skills, viewer, prompt, welcome |
| **Target release** | 0.1.0 |
| **Related links** | [ADR 0046](../adr/0046-reach-core-functions-from-the-ribbon-and-the-assistant.md); the ribbon is [ADR 0047](../adr/0047-replace-the-menu-bar-with-an-icon-ribbon.md) |

## 2. Summary

- **Problem statement:** Going back or reloading by prompt costs a model request, while bookmarks, zoom and viewer mode can't be asked for at all.
- **Desired outcome:** Instant page controls are buttons and keys only; the assistant and `/bookmark` add bookmarks and notes; core functions stay reachable both ways.

## 3. Background and Context

- **Motivation:** The request: "open and navigate pages: remove from the LLM prompt (skills) as this needs to be fast an deterministic […] add skills for adding bookmarks and notes […] keep the core functionality accessible to both ribbon commands and LLM manipulation, now and for future (set the instructions accordingly)".
- **Reading chosen:** Back, forward, reload and stop leave both the assistant and the built-in skills. "Now" includes zoom and viewer mode, which the ribbon gets.

## 5. Non-Goals

- The ribbon itself.
- Removing or rewriting notes by asking; `/note` does that.
- Theme, home page, tab looks and restoring closed tabs for the assistant.

## 7. Functional Requirements

1. `add_bookmark` bookmarks the current page, or a visited one by address, with a note or its title. It never loses a note already there.
2. `/bookmark [note]` does the same without the model. `/note` stays.
3. `zoom_page` and `viewer_mode` do what the keys do.
4. `go_back`, `go_forward`, `reload` and `stop` aren't offered to the model; saved macros with them keep working.
5. The root `CLAUDE.md` holds the rule for core functions.

## 10. Technical Notes

- The assistant keeps `navigate` and `new_tab`, to open pages when a larger task needs it (the owner's answer, 2026-12-31). The help no longer suggests asking for a page: typing its address is faster.

## 11. Acceptance Criteria

- [x] The assistant bookmarks the current page with a note, also with page and history access off.
- [x] Another address needs history access and must be in the history.
- [x] A second note goes below the first; without a note an existing bookmark stays as it is.
- [x] `/bookmark` works without a model request in every window, on that window's page.
- [x] The four navigation tools are neither offered nor run for the model, and replay in macros.
- [x] The assistant zooms the page and turns viewer mode on and off, and says when there is nothing to simplify.
- [x] The rule for core functions is in `CLAUDE.md` and ADR 0046.

## 12. Testing / Verification

- Automated: unit tests in agent, history, skills and viewer; `e2e/stacks.spec.ts › every window has a prompt…`, `e2e/translate.spec.ts`.
- Not tested: whether a real model picks the new tools (the tests use a fake CLI).

## 13. Rollout / Follow-up

- The ribbon (PR 193) was merged first, so back and reload have buttons.

## 14. Changes during implementation

- `zoom_page` calls the page zoom that the ribbon added to navigation.
