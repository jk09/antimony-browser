# 0054. Keep the recent pages of a tab loaded

- Status: Proposed
- Date: 2027-01-01
- Features: navigation, stacks
- Spec: waking-pages-j6t2vq

## Context
Going through a tab's page history feels like switching tabs in other browsers, but a tab had one page view (ADR 0008): every page replaced the one before, and going back built it anew. A playing video or typed text was lost. ADR 0008 counted on Chromium's back-forward cache; Electron doesn't have it, also not with the feature switched on (tried with Electron 44.5). That cache would pause players anyway and forgets a branch once another link is followed.

## Options considered
1. **Keep only the page that is left through the history** – simple, but the page a link was clicked on is gone before the history is ever used.
2. **Open every next page in a view of its own by stopping the navigation in `will-navigate`** – Electron doesn't say whether it is a form with data to send, and a page loaded by the browser instead sends `SameSite=Strict` cookies to other sites' links and has no session storage.
3. **Turn a plain click on a link into Chromium's own new-window request, and take the page it makes as the tab's next one** – the request, referrer and cookies are the link's own, the session storage is copied. Needs a script in the page that sees the click last.

## Decision
Option 3. The script runs in an isolated world in every page's main frame; a random word among the features of its `window.open` tells its requests from the page's own. It clears the new page's `opener`. It leaves alone what the page handles itself, scripted clicks, downloads, links with a target and links within the page. Addresses typed or opened by the assistant get a new view too, and so does a page of the history that isn't loaded any more: it gets the tab's session history (`navigationHistory.restore`), so Chromium puts back its scroll position and form fields.

Kept pages run on like background tabs. Up to 8 are kept in all tabs together, besides the one each tab shows; the one left longest ago is closed first, one that plays sound last. Stuck pages are ended as before (ADR 0041).

## Consequences
- Up to 8 more loaded pages in memory.
- A video goes on playing after its page is left, until it is paused, muted or its page closed. The ribbon's speaker and its list include it.
- A page opened by a link starts with an empty session history. Buttons written as `history.back()` are caught; a page whose own script calls it later finds nothing to go back to.
- Forms, redirects by script and single-page apps still replace the page in its view. The page before loads again then, without its session storage.
- A kept page shows what it showed when it was left, for example signed in after signing out elsewhere. Reload brings it up to date.
- Pages of a site linked from one another may share a process, as pop-ups do (ADR 0049).
- Pop-ups and new tabs no longer close with the page that opened them (`outlivesOpener`): that one may be a kept page that is closed to save memory.
