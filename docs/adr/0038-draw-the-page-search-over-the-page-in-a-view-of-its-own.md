# 0038. Draw the page search over the page in a view of its own

- Status: Accepted
- Date: 2026-12-30
- Features: stacks, navigation
- Spec: twin-lantern-k8r2vd

## Context
Page views lie over the chrome UI, so nothing the chrome UI draws can overlap a page. Under the breadcrumbs the page search therefore pushed the page down and looked different from the popup in the list. It should float over the page there too.

## Options considered
1. **Push the page down** – no new view, but the page jumps and the popup can't look like the one in the list.
2. **Hide the page view and show a picture of it** – no new view, but the page freezes, videos stop being visible and the swap can flicker.
3. **A view that loads the chrome UI's document with a preload** – like a stack's own window; it needs its own IPC, state and theme updates for one small box.
4. **A view the chrome UI fills** – the chrome UI opens an empty window, main makes it a transparent `WebContentsView` on top, and React renders the popup into its document.

## Decision
Option 4. The chrome UI's window-open handler allows exactly one window: `about:blank` named `SEARCH_POPUP`; all others stay denied. The view uses `secureWebPreferences` without a preload, can't navigate, and inherits the chrome UI's Content Security Policy. The chrome UI tells main where it goes (`stacks:place-search`, validated). Page views are added at the bottom, so a popup stays on top.

## Consequences
- The popup is the same component in both layouts and shares the chrome UI's state; no second app or preload.
- It has the keyboard as a view of its own: shortcuts are caught there too, and losing the focus closes it.
- Its transparent edge, which shows the shadow, covers a few pixels of the page while it is open.
- Other lists that push the page down could use the same view, with a name of their own in the handler.
