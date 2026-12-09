# Feature Specification: Centred prompt, background result pages

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Centred prompt and background result pages – the prompt leaves the sidebar for a popup at the middle of the page; requests that produce something to read run into a background result page, marked when ready |
| **Spec ID** | quiet-lens-c4n9tw |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-09 10:00 +00:00 |
| **Last updated** | 2026-12-09 16:00 +00:00 |
| **Affected features** | prompt, agent, stacks, navigation, link-summaries, skills |
| **Target release** | 0.1.0 |
| **Related links** | Spec glass-meridian-f5y2nq (field of view prompt); ADR 0004 (assistant reads pages), ADR 0008 / 0011 (stacks), ADR 0022 (link summaries into the conversation); new ADRs: result pages in the chrome UI, the corner status view |

**Status definitions:**
- **Draft:** The spec is being written or reviewed. The scope may still change.
- **Active:** The spec is approved and being implemented.
- **Done:** The feature is shipped. Record any changes from the spec in section 14.

## 2. Summary

- **Problem statement:** The assistant panel (stacks tree, conversation, prompt) sits beside the page all the time. To type, the user moves their eyes to the bottom right; while the assistant works, the conversation grows and moves beside the text they are reading. Both pull attention away from the page.
- **Desired outcome:** The page gets the whole window. The prompt appears where the user is already looking, at the middle of the page, with one shortcut. A request that acts on the page runs in place. A request that produces something to read (an answer, a list, other stacks changed) runs in a background result page, so the user keeps reading; a small mark says when the result is ready.

## 3. Background and Context

- **Current behavior:** The assistant panel is docked on the right, shown at start (Ctrl/Cmd+B hides it). Ctrl/Cmd+L focuses its prompt. Ctrl/Cmd+I opens the field of view (the same prompt as a card over the page), which only hands the entry to the sidebar prompt and flies there. The conversation, approvals and `/link-summaries` results appear in the panel. While the assistant runs, stacks can't be switched, created or closed, and page tools act on whatever tab is active.
- **Motivation:** Fewer things moving at the edge of vision while browsing; no eye movement to type.
- **Related issues or references:** spec glass-meridian-f5y2nq introduced the field of view card this builds on.

## 4. Goals

- The prompt is a popup centred on the page, opened and closed by a shortcut, and is the only prompt.
- The sidebar is hidden by default and holds only the stacks tree (and history's overlay views).
- Requests whose result is something to read run in a background result page; the user keeps browsing meanwhile.
- A result page shows when it is ready: on its title in the stacks tree, switcher and `@` suggestions, and in a small corner badge.
- Approvals appear in the centred popup.

## 5. Non-Goals

- Several assistant runs at the same time: one run at a time stays the rule.
- Keeping result pages after a restart (they live for the session; see open questions).
- A model call to classify requests before they run.
- Changing the debugger, the history views, Recall, the map, the skills page or the welcome page beyond where they used to read the panel's state.

## 6. User Stories

- As a reader, I press Ctrl/Cmd+L and type where I am looking, without moving my eyes to the side of the window.
- As a reader, I ask "what does this paper conclude, and are there newer results?" and keep reading while the answer is prepared in a background page; a quiet mark tells me when to go and look.
- As a user, I ask "click the cookie banner's Reject button" and it happens on the page in front of me, with no new page opened.
- As a user, I approve a click in a popup in the middle of the page, where I am looking.

## 7. Functional Requirements

### Prompt popup (prompt)
1. Ctrl/Cmd+L, Ctrl/Cmd+I and Ctrl/Cmd+Alt+I all open the prompt popup centred on the page area (today's field of view card, with a dimmed snapshot of the page behind it, the page view hidden while it is open); the same shortcut closes it again. Escape (after closing suggestions), a click outside the card, or sending an entry closes it.
2. The popup's prompt is the full prompt: it runs URLs, commands, macros and questions itself (no hand-off, no flight to the sidebar). Everything the sidebar prompt did – suggestions, `@` mentions, attachments, model picker, history (↑), the Send feedback icon – works in the popup. The sidebar has no prompt any more.
3. A command that fails (e.g. missing macro argument) keeps the popup open with its text and the error, as today.
4. After a URL, command or page-only request is sent, the popup closes and the page (view) gets focus back.
5. When a new stack opens without a home page (today: "opens the prompt"), the popup opens.

### Sidebar (prompt, stacks)
6. The assistant panel starts hidden. Ctrl/Cmd+B shows or hides it as today; it holds the stacks card (header) and history's overlay views, but neither the conversation nor the prompt. It no longer shows itself for an approval. Opening history (`/history`) still shows it.

### Where a request runs (agent)
7. Every request (a question to the model) starts *in place*, bound to the tab it was typed on. While it runs, the corner badge (§ 13–15) shows the current step ("Reading the page…", "Clicking 'Reject all'…") and Stop; Escape in the popup or the badge's Stop stops it.
8. The run *moves to a result page* as soon as it does any of these: writes assistant text longer than a short acknowledgement (more than one sentence or 200 characters), produces a `links` item (`/link-summaries`), or calls a tool that acts outside the current tab (`new_stack`, `switch_stack`, `close_stack`, `close_page` of another stack, `move_stack`, `rename_stack`, `list_stacks`, `search_history`, `recall_history`, `import_browsing_data`). Moving creates the result page in the background (§ 10) and from then on the conversation of that run is shown there; the user stays where they are.
9. A run that never moves ends in place: its last line ("Done – clicked 'Reject all'", or an error) shows in the corner badge for 4 s, then the badge goes.
10. Page tools (`read_page`, `click`, `type_text`, `navigate`, …) always act on the tab the run is bound to, even when the user switches to another stack meanwhile. While a run is active the user may switch, open and close stacks freely; closing the bound tab stops the run with an error in its result page (or badge).
11. `/link-summaries` always produces a result page (it is a `links` result).
12. Macros and other replays of tool calls (no model) run in place as today; their errors show in the badge.

### Result pages (stacks, navigation, agent)
13. A result page is a new stack, named after the request (slug of its first words, the usual naming rules), placed on top of the stack order but not made current. Its single page has the request as its title. It shows, over the page area when it is current, the run's conversation: the request, the steps as compact lines, the answer, links lists, errors. No web content is loaded for it; links in it open in a new stack through navigation as http(s) only.
14. While its run is active the result page's title carries a running mark (a small spinner) in the stacks tree, the switcher list and `@` suggestions; when the run ends it carries a *ready* dot until the user first shows that stack. An error ends it with an error mark instead of the dot.
15. A follow-up typed in the popup while a result page is current continues that conversation (`--resume`) and runs into the same result page.
16. Result pages are closed like any stack (×, Ctrl/Cmd+W, `close_stack`); closing one whose run is active stops the run.

### Corner badge (prompt)
17. A small badge in the bottom-right corner of the page area, over the page, shows: the running step and Stop for the active run (in place or in a result page), "Result ready · Ctrl/Cmd+J" when a result page is ready and unseen, or the last line of an in-place run (4 s). Nothing is shown otherwise.
18. Ctrl/Cmd+J or a click on the badge shows the newest ready result page (Ctrl/Cmd+J again: the next one). The badge never takes keyboard focus from the page on its own.

### Approvals (prompt, agent)
19. A pending approval opens the centred popup in approval mode: the question and the Allow / Allow for this run / Deny buttons, Allow focused, over the dimmed snapshot of the page the run is bound to (if that tab isn't shown, the popup says which stack it is about). It stays open until answered; Escape there means Deny. The decision is also recorded in the run's conversation.

## 8. Non-Functional Requirements

- Performance: opening the popup stays under 100 ms to visible card (snapshot may follow); no layout of the page view changes when the popup or the badge appears.
- Reliability: a result page whose run crashes ends with an error mark; a gone bound tab ends the run.
- Security: result pages are chrome UI (React in the chrome UI's webContents), never web content; no web page gets a preload, IPC or the run's text. The corner badge is a small view showing chrome UI content; how it is made and how its IPC sender is checked goes in a new ADR. New IPC (all validated): `agent:show-result`, `agent:result-ready`, stacks state carries a result page's run status. `secureWebPreferences` unchanged.
- Privacy: result pages live in memory only for the session; closing one drops its conversation. Nothing new is sent to the model.
- Accessibility: the popup is a `dialog`, the approval an `alertdialog`; the badge is a `status` live region (polite), its text readable without the colour of the dot; marks respect `prefers-reduced-motion` (no spinner animation).
- Platforms: Ctrl on Windows/Linux, Cmd on macOS; the shortcuts are caught in `before-input-event` of page views as today.

## 9. UX / UI Notes

- User flow: Ctrl/Cmd+L → type → Enter → popup closes → (page-only) the badge shows the step, then "Done", then fades; (otherwise) the badge says "Working on 'what does…' in @what-does-this" and later "Result ready · Ctrl/Cmd+J" → Ctrl/Cmd+J shows the result page.
- Visual considerations: the window shows only the page by default. The badge is one line, small, low-contrast surface with the theme's colours, no motion apart from the spinner (none with reduced motion). The ready dot is the theme's accent colour.
- Edge cases: a second request while a run is active – the popup says "The assistant is busy – Stop it first" and keeps the text; the bound tab navigates away by the user during a run – the run continues on that tab; the window is narrower than the card – the card shrinks to the page area minus 16 px.

## 10. Technical Notes

- Proposed approach:
  - prompt: `FieldOfView` becomes the prompt host (`Prompt` without `compose`); `AssistantPanel` loses the `Prompt` and the `conversation` slot, starts hidden; a `CornerBadge` component; the approval popup reuses the field of view frame.
  - agent: the run gets a `tabId` (the tab it started on); `BrowserPort` resolves that tab instead of `getPage()`; the agent state gains `placement: 'in-place' | { resultStackId }` and decides the move by the rules of § 8; a conversation per result page (map stackId → items, CLI session id).
  - stacks: a stack `kind: 'result'` with no tab and no URL; not stored in `stacks.json`; state rows carry `run: 'running' | 'ready' | 'error' | null`; switching to one hides the page view and shows the result page view (like the skills page); the "disabled while the assistant runs" rules go.
  - navigation: `getTabs()` lets the agent look up a page by tab id; the page view stays hidden while a result stack is current.
  - link-summaries / skills: `/link-summaries` results go to a result page.
- Process split: main decides placement and owns result conversations; UI renders popup, badge and result pages; IPC as in § 8.
- Dependencies: no new npm packages.
- Risks / unknowns: the badge over the page needs a view above the page view (pages sit above the chrome UI); binding runs to a tab touches every page tool; letting the user switch stacks during a run changes several stacks invariants.
- Open questions: should result pages survive a restart (stored question and final answer)? Proposed: not now (session only).

## 11. Acceptance Criteria

- [x] Ctrl/Cmd+L, +I and +Alt+I open the centred prompt popup and close it again; the window has no other prompt – unit + e2e
- [x] The popup runs URLs, commands, macros and questions itself; a failing command keeps its text and error – unit
- [x] The assistant panel starts hidden, has no prompt and no conversation, and Ctrl/Cmd+B still toggles it – unit + e2e
- [x] A page-only request (only page tools, short answer) opens no result page and ends with its last line in the badge – unit (agent) + e2e
- [x] A request with a longer answer, a links list or a cross-tab tool opens a background result page that shows the run's conversation, without switching to it – unit + e2e
- [x] Page tools act on the tab the run started on after the user switched stacks – unit (agent)
- [x] The result page's title shows running, then ready (until first shown) or error, in the switcher's list and by the current stack's name – unit (stacks); not in `@` suggestions (see 14)
- [x] The badge shows the running step, "Result ready · Ctrl/Cmd+J", and Ctrl/Cmd+J or a click shows the newest ready result – unit + e2e
- [x] An approval opens the centred popup with Allow focused; Escape denies – unit
- [x] A follow-up typed on a result page continues its conversation – unit (agent)
- [x] Closing a result page with an active run stops the run – unit
- [x] Result pages are not written to `stacks.json` – unit (stacks)
- [x] The page view's bounds never change when the popup or badge appears – e2e

## 12. Testing / Verification

- Manual test plan: with the fake CLI: ask a question → keep reading → badge → Ctrl/Cmd+J; ask for a click → approval popup → badge "Done"; `/link-summaries` → result page; switch stacks during a run.
- Automated test coverage: Vitest for agent placement and tab binding, stacks result rows, popup, badge; Playwright `e2e/prompt.spec.ts` and `e2e/stacks.spec.ts` updated for the popup instead of the sidebar prompt.
- Regression considerations: many e2e tests type into the sidebar prompt; they move to the popup. Invariants in prompt, agent and stacks READMEs that mention the panel, the conversation or "disabled while the assistant runs" change.

## 13. Rollout / Follow-up

- Rollout plan: one PR; no flag (the old sidebar prompt goes).
- Follow-up work: persist result pages; several runs at once.

## 14. Changes during implementation

- **Escape closes the popup, it doesn't stop a run.** With the prompt out of sight during a run, Escape stopping it would be surprising; Stop is the badge's button (or `/stop`).
- **IPC names.** `agent:result-seen` (UI → main) and `run`'s optional `resultId`, plus `prompt:show-result`, `prompt:set-badge` and `prompt:badge-action`, instead of the planned `agent:show-result` / result-ready channels: the badge is the prompt's, and agent state already carries results and activity.
- **A closed bound tab stops the run at its next tool call**, not at once: the agent asks navigation for the tab (`getTabPage`) when it needs it.
- **Skill runs move too.** A replayed skill step with a cross-tab tool (`/import-edge`) moves its run to a result page, like a model's tool call.
- **The acting frame shows only for in-place runs**; a result page shows its own Working… state.
- **The stacks list shows the hidden side panel** (Ctrl+Tab, the switcher), and **Ctrl/Cmd+L no longer shows the panel**. File → Toggle Assistant is renamed Toggle Side Panel.
- **Result marks are not in `@` suggestions**: a result stack has no pages to suggest; the mark is in the switcher's list and by the current name.
- **Screenshots of a bound tab that isn't shown may be blank** (Chromium doesn't paint hidden views); page text and element tools work.
- **The badge is removed from the window while empty** rather than hidden, so it never takes clicks or focus.
