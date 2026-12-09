# 0024. Show the assistant's status in a sandboxed corner badge view

- Status: Proposed
- Date: 2026-12-09
- Features: prompt, agent
- Spec: quiet-lens-c4n9tw

## Context
With the side panel hidden, the user needs a small, quiet sign of what the assistant is doing (with Stop) and when a background result is ready (with Show and Ctrl/Cmd+J). Page views (`WebContentsView`s) are drawn above the chrome UI's webContents, so anything the chrome UI renders in the page area is covered by the page.

## Options considered
1. **Draw it in the chrome UI and cut a hole in the page view** – no new view, but resizing the page view reflows the page each time the badge changes, which is the distraction the spec removes.
2. **Inject the badge into the page** – changes web pages (see ADR 0022: never again) and gives pages a way to fake or click it.
3. **A separate tiny `WebContentsView` above the page view** – no reflow, no page changes; one more view that must stay on top and stay harmless.

## Decision
Option 3. Main creates the badge view lazily on its own in-memory partition (`antimony-badge`), with the app's `secureWebPreferences`, no preload and no IPC. It loads a fixed `data:` document (`shared/badge.ts`, CSP `default-src 'none'`, inline style and script only). Main renders state into it with `executeJavaScript('render(<JSON>)')` from a validated `prompt:set-badge` payload (state, text, action, rect, theme colours). A click is signalled back by the document setting its fragment (`#<n>-open|stop`), which main reads from `did-navigate-in-page` and turns into `prompt:badge-action`. It is raised above page views when they are added or navigate, and removed from the window while there is no badge.

## Consequences
- The badge can't be reached or styled by web pages, and it can't call anything but the two fixed actions.
- Main now runs script in a view it owns; the payload is validated and passed as JSON, never concatenated text.
- Screenshots and focus handling must ignore it (tests look it up by its `data:` URL).
- If page views move to a different z-order mechanism, `raiseBadge` must follow.
