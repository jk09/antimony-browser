# navigation – agent notes

- Load pages only through `navigation:go` / `getPage().load` / `toUrl`, never `loadURL` with unchecked input.
- The page view sits above the chrome UI: anything that must be visible changes the page area's box (assistant panel, debugger, find bar; the browser's own pages, class `system-page`, shrink it to nothing while shown), and `PageArea` reports it as insets. The exceptions are prompt's field of view and stacks' overview, which hide the page view (`setHidden`, each under its own name) and keep its size.
- Insets are the chrome UI's CSS pixels; main multiplies them by its zoom factor. Anything else mapping chrome UI coordinates onto views must do the same.
- Start navigations through `open(url, transition)` (or set `pending`) so `onPageEvent` reports how they started; anything else is reported as a link.
- A tab has one shown `Page` and kept ones (ADR 0054). State of a document (pending transition, input time, session-history index, problem) lives on the `Page`; the rest on the `Tab`. Listeners on a page's contents must ask `shown()` first: `tab.contents` may be another page by now. `tab.before` is the page still in view while the new one loads (`inSight`); every `PageEvent` carries its `tabId`, and listeners that care about the visible page check `getTabs().active()`.
- Start them inside `start(page, …)`, so a stuck page can be left; it may run the callback again, so set `pending` in it.
- Don't touch a page view inside its `responsive` event: it also fires while Chromium starts a new process for an ended page, and the whole browser crashes. Chromium sends neither `unresponsive` nor `responsive` to a page with a debugger attached, so Playwright can't test them.
- Back/forward go through the history resolver when one is set (stacks); don't call `navigationHistory.goBack/goForward` elsewhere.
- A `prepare`d tab's events are held until it is first activated: listeners see its whole load at once, after `activated`.
- Text of any length above the page area (the address bar) needs `contain: inline-size`, or it widens the page area and squeezes the panels.
- Playwright emulates focus: moving focus from the chrome UI to the page view blurs nothing in e2e tests, though it does in the app.
- Playwright's Escape goes to the page past the browser and leaves full screen alone; use `sendInputEvent` (`e2e/video.spec.ts`).
