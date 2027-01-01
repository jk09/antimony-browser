# 0053. Let pages fill the screen

- Status: Proposed
- Date: 2027-01-01
- Features: navigation
- Spec: wide-curtain-f6m2tj

## Context
Web pages were denied every permission. Full screen is one of them in Electron, so the full-screen button of every video player did nothing.

## Options considered
1. **Ask the user each time, or per site** – the most careful, but there is no permission prompt yet, and no browser asks for this.
2. **Allow it on known video sites** – a list to keep, and every other player stays broken.
3. **Allow it for every web page** – as other browsers do; Chromium itself asks for a click or key press first, and a frame needs its page's leave.

## Decision
Option 3, for the browsing session only. The chrome UI and the results of scripts still get no permission, and web pages no other one.

## Consequences
- A page that fills the screen could draw a false browser or sign-in window. Other browsers show "press Esc to leave" for a moment; Antimony doesn't yet.
- Escape always ends it: a page can't take that key, as the keyboard lock stays denied. So do F11, another tab and anything the chrome UI makes room for.
- Full screen without a click (`automatic-fullscreen`) stays denied.
