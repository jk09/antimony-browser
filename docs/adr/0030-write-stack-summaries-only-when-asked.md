# 0030. Write stack summaries only when asked

- Status: Accepted
- Date: 2026-12-28
- Features: stacks
- Spec: mosaic-shelf-t6w2np

## Context
Each square of the stack history shows a short summary of its stack. A useful sentence about 50 stacks needs a model, which means sending it what the user browsed. So far nothing of the stack history goes to a model, and history sends page content only when the user turned `summaries` on.

## Options considered
1. **On a click** – a list of page titles until the user presses **Write summaries**; one click covers up to 60 stacks.
2. **Automatically with `/history-summaries on`** – no click, but that switch promises summaries of single pages the user spent time on, not titles of all stacks.
3. **Always automatically** – sends browsing data nobody asked to send.
4. **Never with a model** – nothing leaves the computer, but a list of titles isn't much of a summary.

## Decision
Option 1. The model gets the names of the stacks, and for up to 30 pages of each the title and the site, as untrusted data. It gets no addresses, page content or pictures, and no pages deleted from history. The sentence is stored in `stack-history.sqlite` with the number of pages it was written for; once that number changes the button offers to write it again.

## Consequences
- Until the click, and for new stacks, squares show page titles instead of a sentence.
- Summaries stay on disk, unencrypted, until their stack is deleted, one of its pages is deleted from history or history is cleared.
- The database is at schema 2; an older Antimony refuses it and starts a new stack history, setting this one aside.
