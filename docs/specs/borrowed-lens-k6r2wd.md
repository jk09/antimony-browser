# Feature Specification: Readability in the viewer

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | The viewer finds a page's main content with Mozilla's Readability |
| **Spec ID** | borrowed-lens-k6r2wd |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-30 15:40 +00:00 |
| **Last updated** | 2026-12-30 15:46 +00:00 |
| **Affected features** | viewer |
| **Target release** | 0.1.0 |
| **Related links** | [quiet-column-v9k4tr](./quiet-column-v9k4tr.md), [ADR 0042](../adr/0042-find-a-pages-main-content-with-readability.md) |

## 2. Summary

- **Problem statement:** The viewer's own rules for finding the main content are proven on few sites.
- **Desired outcome:** It uses the library behind Firefox's Reader View. The request: "use Mozilla Readability".

## 4. Goals

- Goal 1: Articles are cut as Readability cuts them.
- Goal 2: Pages that aren't articles can still be shown simplified.

## 5. Non-Goals

- Any change to the viewer's controls, looks or shortcuts.
- Bylines, excerpts and the other details Readability reports.

## 7. Functional Requirements

1. On an article, the viewer shows what Readability finds, under the page's title.
2. On any other page it shows the main part, without sharing buttons, adverts and the like; comments stay.
3. Hidden text, forms, scripts and frames are never shown.

## 8. Non-Functional Requirements

- Performance: as before; the longest page tried (210,000 characters) takes about half a second.
- Security: Readability runs in the viewer's isolated world, on a copy with only listed elements and attributes.

## 10. Technical Notes

- `src/features/viewer/shared/page-scripts.ts`; the package is a dev dependency because it is bundled, like React.

## 11. Acceptance Criteria

- [x] An article shows without menus, sidebar, footer and hidden text, and its pictures load.
- [x] A page that is no article shows its main part.
- [x] The other viewer tests still pass.

## 12. Testing / Verification

- Automated test coverage: `e2e/viewer.spec.ts`.
- Manual test plan: compared with the old rules on 12 pages of nodejs.org, github.com, pypi.org and crates.io.

## 14. Changes during implementation

- Built before the spec was approved, since all of it can be undone; approved by merging [PR 181](https://github.com/jk09/antimony-browser/pull/181).
