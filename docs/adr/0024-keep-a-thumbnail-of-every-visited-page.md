# 0024. Keep a thumbnail of every visited page

- Status: Proposed
- Date: 2026-12-27
- Features: history
- Spec: joined-lookup-u4k9vd

## Context
Pictures existed only for pages with a visit of 30 s active time (ADR 0006), enforced by a CHECK on `pages.screenshot`. Most visits are shorter, so most rows of the history list had an empty picture box. Those screenshots (800 px) can also go to the model for Recall by sketch (ADR 0010).

## Options considered
1. **A `thumbnails` table with a 320 px picture of every page** – small, separate from the costly screenshots and from what may go to a model; a second picture for long visits.
2. **Drop the 30 s rule for screenshots** – one picture per page, but about five times the storage, a rebuild of `pages`, and far more pages whose pictures can go to the model.
3. **Show the page's `og:image`** – nothing to store, but the history list would load pictures from sites, telling them that it was opened.

## Decision
Option 1. Schema version 2 adds `thumbnails`. A thumbnail is taken 0.4 s after a page loads and refreshed at most once a day, never for pages with password or payment-card fields. Where there is none, the list shows the site's first letter.

## Consequences
- Pictures of briefly seen pages are now stored on disk, unencrypted, until the page or history is deleted.
- Roughly 10–20 KB more per page.
- Pages visited before this change, imported pages and pages left before they loaded show the letter until the next visit.
- An older Antimony can't open a version 2 database; it moves the file aside and starts an empty history.
