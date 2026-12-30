# 0041. End a stuck page when the user leaves it

- Status: Proposed
- Date: 2026-12-30
- Features: navigation, feedback
- Spec: sturdy-lifeline-k3v8qd

## Context
A page in an endless loop can't be left: the new page of the same site waits for the old one's process, which never answers. Chromium's own `unresponsive` event comes only after about 15 seconds of unanswered input in the page, and going back or reloading from the browser isn't input in the page. An address typed in the prompt opens a stack of its own, but the stuck page's stack stays stuck.

## Options considered
1. **Only offer to end it on Chromium's event** – nothing ends without a click, but going back or reloading before that still does nothing.
2. **Ask every page for a sign of life all the time** – finds stuck pages early, but costs every page work and flags pages that are only busy.
3. **Ask only when the user leaves and nothing happens, and end the page without an answer** – no cost otherwise; a page the user is leaving has nothing left to lose but unsaved input it can't save anyway.

## Decision
Option 3, together with the bar of option 1 for pages the user stays on. The question is an empty script in the page's main frame; a page waiting for a slow server answers it and is left alone.

## Consequences
- Leaving a stuck page takes about 4 seconds.
- Pages of the same site that share the process end too. They were stuck as well, and offer to reload.
- `endedOnPurpose` tells feedback not to ask for a crash report. Anything else that ends a renderer deliberately should go through the same function.
