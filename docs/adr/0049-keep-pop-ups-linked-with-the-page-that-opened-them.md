# 0049. Keep pop-ups linked with the page that opened them

- Status: Proposed
- Date: 2026-12-31
- Features: navigation, stacks
- Spec: returning-envoy-d7p4kx

## Context
Every new-window request was refused and its address loaded in an unrelated tab. "Sign in with Google" and similar buttons open a pop-up that sends its result to `window.opener`. Without one the result goes nowhere: the pop-up stays open as a blank page and the site stays signed out. [branching-trail-k4w9zp](../specs/branching-trail-k4w9zp.md) left this out knowingly (non-goal 4).

## Options considered
1. **Leave it** – no page ever holds another, but signing in through a pop-up doesn't work anywhere.
2. **Link only known sign-in sites** – a smaller surface, but a list to keep, and every other service stays broken.
3. **Adopt the page Chromium makes for the pop-up** (Electron's `createWindow`) – works as in other browsers, by Chromium's rules.

## Decision
Option 3. The pop-up is still a tab: a `WebContentsView` with `secureWebPreferences` on the browsing session, without a preload. No window is created.

## Consequences
- A pop-up opened by a script and its page can message each other and change each other's address; they read each other only when of one origin. `noopener`, `target="_blank"` and Ctrl/middle-click links give no link, as in Chrome.
- A pop-up may share the process of the page that opened it, so a stuck one can take the other along (ADR 0041).
- A page can close its own tab where Chromium allows it; the tab that opened it is shown again.
- A pop-up restored after a restart has lost its page, as in other browsers.
