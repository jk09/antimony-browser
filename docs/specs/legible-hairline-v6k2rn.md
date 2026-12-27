# Feature Specification: Readable colours and calmer motion in the browser's own UI

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | The built-in palettes meet the contrast rules generated themes already meet; the history map's controls are styled; pulsing dots respect reduced motion |
| **Spec ID** | legible-hairline-v6k2rn |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-27 17:00 +00:00 |
| **Last updated** | 2026-12-27 17:30 +00:00 |
| **Affected features** | appearance, agent, history, prompt, stacks |
| **Target release** | 0.1.0 |
| **Related links** | [fitting-palette-t7q3mw](./fitting-palette-t7q3mw.md) (contrast rules), ADR 0016 |

## 2. Summary

- **Problem statement:** Extracting the design system from the stylesheet showed five defects: field borders at 1.3–1.9:1, green and accent text just under 4.5:1 on the light window ground, attachment names at 2.2–2.4:1 in the user's message bubble, unstyled controls on the history map, and pulsing dots that ignore reduced motion.
- **Desired outcome:** The default look meets the rules the app enforces on generated themes, and the map's controls look like Recall's.

## 3. Background and Context

- **Motivation:** The user's request to fix the problems found while extracting the design system.
- **Current behavior:** `checkTheme` repairs generated themes only; nothing checks the palettes in `styles.css`.

## 4. Goals

- Goal 1: Every text colour reaches 4.5:1 and every field border 3:1 on the grounds it is used on, in light and dark.
- Goal 2: A test keeps it that way.

## 5. Non-Goals

- Non-goal 1: Changing the rules for generated themes.
- Non-goal 2: Restyling other views.

## 7. Functional Requirements

1. `--field-border`, and in light `--accent` and `--ok` (with the cloud colours that equal them), change lightness only, just far enough to pass.
2. Lines that only divide areas (under the assistant and debugger headers, under suggestions) use `--card-border`, so they stay quiet.
3. Attachment names in the user's bubble take the bubble's text colour.
4. The history map's filter, time range and zoom look like Recall's controls; the chosen range is filled.
5. With reduced motion the prompt's status dot and the loading dot don't pulse.

## 8. Non-Functional Requirements

- Accessibility: WCAG 2.2 SC 1.4.3 and 1.4.11.

## 11. Acceptance Criteria

- [x] Both built-in palettes pass `checkTheme` unrepaired, and field borders reach 3:1 on all four grounds
- [x] Field borders also reach 3:1 on the code ground (key caps), and the focus colour 4.5:1 on every ground
- [x] Attachment names are readable in the bubble in light and dark
- [x] The history map's controls are styled, with the chosen range filled
- [x] The dots hold still with reduced motion

## 12. Testing / Verification

- Manual test plan: Render the UI in light and dark, with an attachment sent, the history map open and reduced motion on.
- Automated test coverage: `src/app/renderer/styles.test.ts`

## 13. Rollout / Follow-up

- Follow-up work: none; the README's screenshots were retaken.

## 14. Changes during implementation

- Written and implemented in one go from the request; review happens on the pull request.
- Follow-up after the first pull request (#111) was merged: a recheck found key-cap borders at 2.6:1 on the code ground in dark, and the focus colour at 4.496:1 as text on the light window ground. Dark `--field-border` and light `--focus` (with `--cloud-1`, which equals it) moved again, lightness only, and the test covers both.
