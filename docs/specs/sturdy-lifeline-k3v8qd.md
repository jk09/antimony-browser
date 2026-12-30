# Feature Specification: Say what failed, and offer a way out

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Failure handling for pages, the browser's interface and its files |
| **Spec ID** | sturdy-lifeline-k3v8qd |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-30 14:57 +00:00 |
| **Last updated** | 2026-12-30 15:10 +00:00 |
| **Affected features** | navigation, feedback, history, stacks, prompt |
| **Target release** | 0.1.0 |
| **Related links** | [ADR 0041](../adr/0041-end-a-stuck-page-when-the-user-leaves-it.md) |

## 2. Summary

- **Problem statement:** When a page can't load, hangs or crashes, or when a file of the browser is damaged, Antimony shows a blank page or nothing.
- **Desired outcome:** Antimony says in plain words what went wrong and offers a way on.

## 3. Background and Context

- **Current behavior:** Tried on main (fc7cba1). A failed load or a bad certificate leaves a blank page. An endless loop in a page keeps it on screen, also after another address was entered. A crashed chrome UI stays dead. A damaged stacks file is moved aside without a word. After a failed load, Back skips the page that was open before.
- **Motivation:** The owner asked whether the browser has failure handling, got this list and answered "yes, build the proposed things".

## 4. Goals

- Goal 1: No failure of a page looks like an empty page.
- Goal 2: A stuck page can always be left.
- Goal 3: The chrome UI comes back by itself, and a bug in one part of it leaves the others working.
- Goal 4: Lost data is announced, with the place of the damaged file.

## 5. Non-Goals

- Going on to a site with a bad certificate.
- A list of downloads, and resuming them.
- Repairing damaged files.
- Noticing a chrome UI that hangs without crashing.
- Error text in other languages than the rest of the UI.

## 6. User Stories

- As a user, I want to know why a page didn't load so that I can fix the address or my connection.
- As a user, I want to get away from a stuck page without restarting the browser.

## 7. Functional Requirements

1. A failed main-frame load shows a message in the page's place: what went wrong, what to do, the address, Chromium's error name, *Try again*, and *Go back* if there is somewhere to go. Stopped loads and downloads show none.
2. A bad certificate is explained as an unsafe connection. There is no way past it.
3. *Go back* (also the shortcut and the assistant's tool) after a failed load returns to the page that was open before.
4. A crashed page shows a message with *Reload page*.
5. A page that doesn't react to input shows a bar under it: *Wait* or *Reload page*. The bar goes when the page reacts again.
6. When the user leaves or reloads a page and nothing has happened after 1.5 s, main asks the page for a sign of life. Without an answer within 2.5 s, its process is ended and the navigation is started again. A slow server alone never ends a page.
7. Ending a stuck page asks for no crash report.
8. A crashed chrome UI is reloaded, at most 3 times a minute.
9. A bug in a part of the chrome UI shows a message with *Reload the interface* in that part's place; the other parts and the page go on.
10. When a stored file couldn't be read and was set aside, a dialog names what was lost and where the damaged file is, once the window shows.

## 8. Non-Functional Requirements

- Security: two new IPC channels without arguments. Certificate checks stay as strict as they were. Web content gets nothing new.
- Privacy: nothing is stored or sent.
- Accessibility: messages are alerts; the first button takes the keyboard when the page had it.
- Platforms: Windows, macOS, Linux.

## 9. UX / UI Notes

- The message is part of the chrome UI, in its theme, with the page view hidden. While trying again the message stays, with the button disabled.

## 10. Technical Notes

- Process split: main keeps a `problem` per tab and adds it to the navigation state; the chrome UI puts it into words.
- Risks / unknowns: ending a process also ends other pages of the same site that share it. They are stuck as well, and show the message of requirement 4.

## 11. Acceptance Criteria

- [x] An unknown host, a refused connection and a self-signed certificate each show their own message; *Try again* loads the page once it is reachable.
- [x] Back after a failed load shows the page that was open before.
- [x] A crashed page shows a message, and reloading brings it back.
- [x] Going back from a page in an endless loop shows the page before it, without a crash report.
- [x] A slow server doesn't end the page.
- [x] After a crash of the chrome UI the prompt is back and the page is still there.
- [x] A part of the chrome UI that throws is replaced by a message; the prompt still works.
- [x] Starting with a damaged stacks file tells which data was lost and where the file is.

## 12. Testing / Verification

- Automated: unit tests for navigation's main and UI, `src/app/main`, the renderer's guard; `e2e/failures.spec.ts`.

## 13. Rollout / Follow-up

- Follow-up work: a list of downloads that shows failed ones.

## 14. Changes during implementation

- The owner approved the list of missing things in the project instead of this file.
- The bar for a page that doesn't respond has no automated test in the real app: Chromium doesn't report such pages while a debugger (Playwright) is attached. It was tried by script on Linux, which found that updating the page view inside Chromium's `responsive` event crashes the browser; the update now waits for the event to end.
- An address typed in the prompt opens a new stack since PR 177, so a stuck page is left by going back, reloading or an address the assistant opens. The stuck page stays in its stack until then.
