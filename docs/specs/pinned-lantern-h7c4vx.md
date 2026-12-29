# Feature Specification: The current page over a quieter tree, with keys to walk it

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | The current page stays at the top of the tab list, the navigation tree below it is subdued, and keys go back, forward, to the root, the leaf and the current page |
| **Spec ID** | pinned-lantern-h7c4vx |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-29 18:20 +00:00 |
| **Last updated** | 2026-12-29 18:30 +00:00 |
| **Affected features** | stacks |
| **Target release** | 0.1.0 |
| **Related links** | [paired-column-j6w3rk](./paired-column-j6w3rk.md) (guide lines), [quick-quill-p6d2xs](./quick-quill-p6d2xs.md) |

## 2. Summary

- **Problem statement:** The current page is one row somewhere in a tree of up to 500; scrolling hides it, and the tree is as loud as the page in use. The keys only go from row to row.
- **Desired outcome:** The current page is always at the top; the tree is quiet context below it, walked along its branches with keys that are written under it.

## 3. Background and Context

- **Motivation:** The request: "keep the current tab at the top of the list, while the history tree is located below, with a subdued theme. Add keyboard navigation forward/backward/root/leaf/current, add the hint below the tab list".
- **Reading chosen:** The tree stays complete, the current page included, so its lines stay whole. The keys move the focus in the tree and Enter opens the page, so walking past pages doesn't load each one.

## 4. Goals

- Goal 1: See the current page whatever the tree's scroll position.
- Goal 2: Reach any page of a branch without the mouse.

## 5. Non-Goals

- Non-goal 1: Keys that load the previous or next page straight from a web page.
- Non-goal 2: Changing the search results or the overview.

## 7. Functional Requirements

1. The current page's title, loading sign, sound button and × are in a highlighted row between the search box and the tree, which doesn't scroll. A click on it finds the page in the tree.
2. The tree's text, dots and lines are muted; the current page's row has normal text and an accent dot, no fill; the row pointed at or focused has normal text.
3. In the tree: ← the page it was opened from; → a page opened from it; Home the root; End the end of the branch. → and End follow the branch the user came back from, else the one of the current page, else the page opened last.
4. Ctrl/Cmd+E focuses the current page in the tree, also from another page of the tree; on the current page it returns to the web page, as Escape does from anywhere in the tree.
5. The keys are listed under the tree, always visible while the tree is.

## 8. Non-Functional Requirements

- Security: no new IPC.
- Accessibility: muted text keeps 4.5:1; the hint describes the tree (`aria-describedby`).
- Platforms: no Ctrl+Alt combination (AltGr); Cmd+E on macOS.

## 11. Acceptance Criteria

- [x] The current page stays over the tree, with its sound button and ×, also in a stack of 375 pages and in a stack's own window
- [x] The tree is subdued in the light and dark theme
- [x] ← → Home End and Ctrl/Cmd+E move as in 7.3 and 7.4; Enter opens
- [x] The hint is under the tree and wraps in the narrowest panel

## 12. Testing / Verification

- Automated test coverage: `shared/walk.test.ts`, `ui/TabList.test.tsx`, `src/app/renderer/styles.test.ts`, `e2e/stacks.spec.ts`

## 14. Changes during implementation

- Written and implemented in one go from the request; review happens on the pull request.
- End went to the tree's last row before; it now goes to the end of the branch.
