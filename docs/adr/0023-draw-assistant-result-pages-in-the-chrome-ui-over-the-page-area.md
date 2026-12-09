# 0023. Draw assistant result pages in the chrome UI over the page area

- Status: Accepted
- Date: 2026-12-09
- Features: agent, stacks, prompt, link-summaries, skills
- Spec: quiet-lens-c4n9tw

## Context
The prompt moves to a popup over the page and the side panel no longer holds the conversation. A request that produces something to read (a long answer, a links list) or acts beyond its tab (stacks changed, history searched, an import) needs a place to show its result without interrupting the page being read, and a way to find it once it is ready. Results are the assistant's text and links, not web pages.

## Options considered
1. **A real page view (`WebContentsView`) loading a generated HTML result** – looks like any tab, but needs a protocol or `data:` URL for generated content, and a bridge back to the agent for follow-ups and links: web content with IPC, which the security rules forbid without more machinery.
2. **A result "stack" with no tab, drawn by the chrome UI over the page area** – reuses the stacks list, Ctrl+Tab and `@name` for finding it; no web content, no new view; the chrome UI already renders conversation items safely.
3. **A list of results in the side panel** – simplest, but brings the panel (and eye movement) back, which the spec removes.

## Decision
Option 2. When a run moves (`moveToResult` in the agent, at most once per run), its items and CLI session go to a result conversation and stacks' `openResult` adds a stack with no tab (`result: <id>`), opened in the background. Switching to it hides the page view (`tabs.activate(null)`) and the chrome UI's `ResultView` draws the conversation where the page was. A follow-up typed while it is shown continues that conversation (`resultId`). Result stacks are never stored and closing one forgets its conversation.

## Consequences
- No new web-content surface: results are React text, links load through `navigation.go` in a real tab.
- Results last for the session only; keeping them would need a storage format (and a new ADR).
- Stacks gain a stack kind without pages to load: `goToNode`, history and the store must keep skipping result stacks.
- One run at a time remains; parallel runs per result page would need a rethink of the agent's single run state.
