# Feature Specification: One focus ring, readable placeholders and the last gaps to the design system

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | The browser's own UI follows the six written rules of the Antimony design system it broke |
| **Spec ID** | even-focus-n4r7wd |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-27 17:35 +00:00 |
| **Last updated** | 2026-12-27 17:45 +00:00 |
| **Affected features** | agent, appearance, history, prompt, skills, stacks, welcome |
| **Target release** | 0.1.0 |
| **Related links** | [Antimony design system](https://claude.ai/artifact/Af1jzRLYeD9gx9Tott3spR), [the check that found the gaps](https://claude.ai/artifact/Rj6AF3tKSd1vdJ7b2k4tuf), [legible-hairline-v6k2rn](./legible-hairline-v6k2rn.md), ADR 0016 |

## 2. Summary

- **Problem statement:** A check of the browser against its design system found six departures: Chromium's default focus ring on most controls, placeholders in Chromium's grey (3.8:1 in dark), a plain Delete button in history, 11 icon buttons without a tooltip, the current page's address at 4.0:1 while the stacks panel has focus, and generated themes whose focus colour may be too faint for the links it colours.
- **Desired outcome:** All six follow the written rules, in light, dark and generated themes.

## 3. Background and Context

- **Current behavior:** Each feature styled its own focus ring and placeholder, or forgot to; `checkTheme` asked 3:1 of the focus colour on three of the five grounds.
- **Motivation:** The owner asked to fix all six in one pull request.

## 4. Goals

- Goal 1: A new control gets the right focus ring and placeholder without any CSS of its own.
- Goal 2: The focus colour is readable wherever it is used as link text.

## 5. Non-Goals

- Non-goal 1: New colours, sizes or layout.
- Non-goal 2: Changing how a focused text field in the prompt or the stacks search looks: the caret, and the search box's border, show focus there.

## 7. Functional Requirements

1. Every focused control shows a solid 2px ring in `--focus`, from one global rule.
2. Every placeholder is `--muted`, from one global rule.
3. Delete in history has `--error` text, like Delete on the skills page.
4. Every icon-only button has a tooltip, with the shortcut where there is one.
5. In the focused stacks panel the current page's address and × use `--text`.
6. `checkTheme` holds the focus colour to 4.5:1 on all five grounds, and it counts towards a theme's lowest text contrast. The model is told so.

## 8. Non-Functional Requirements

- Reliability: a stored theme with a fainter focus colour is repaired when it is read, by the existing lightness repair.
- Accessibility: WCAG 2.2 SC 1.4.3, 1.4.11 and 2.4.7.

## 10. Technical Notes

- ADR 0016 stands: its 4.5:1 rule for text applies to the focus colour because links use it.

## 11. Acceptance Criteria

- [x] In the running app every focusable control but the two text fields above shows the 2px `--focus` ring, in light and dark
- [x] Every placeholder computes to `--muted`
- [x] Delete in history computes to `--error`
- [x] No icon-only button is without a tooltip
- [x] The current page's address reaches 4.5:1 with and without focus in the panel
- [x] A theme with a faint focus colour is repaired to 4.5:1 on every ground

## 12. Testing / Verification

- Manual test plan: Open every view in light and dark, and tab through its controls.
- Automated test coverage: `src/app/renderer/styles.test.ts`, `src/features/appearance/shared/theme.test.ts`

## 13. Rollout / Follow-up

- Follow-up work: bring the design system's stylesheet and its ThemePicker note in line once this is merged.

## 14. Changes during implementation

- Written and implemented in one go from the owner's request; review happens on the pull request.
- Rings, placeholders, tooltips and contrast were measured in the running app in light and dark, in the stacks panel, prompt, history, recall, history map, skills, theme and welcome views. The debugger's and an attachment's × were not opened; they are covered by the global rule and by reading the code.
