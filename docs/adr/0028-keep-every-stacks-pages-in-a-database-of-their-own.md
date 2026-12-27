# 0028. Keep every stack's pages in a database of their own

- Status: Proposed
- Date: 2026-12-27
- Features: stacks, history
- Spec: kept-thicket-r7n3qa

## Context
`stacks.json` holds only the open stacks: closing a stack or a page, or going past 50 stacks, deleted it for good. Restoring a stack and looking back through its pages need a record of every page that was ever in it, which grows without a limit. history already keeps visited pages and their thumbnails, but doesn't know stacks.

## Options considered
1. **A `stack-history.sqlite` owned by stacks** – written row by row, independent of history's schema versions; pictures and deletions have to be linked to history by address.
2. **Tables in `history.sqlite`** – joins and cascading deletes for free, but one feature's data in another's schema, and an older Antimony sets the whole history aside after the upgrade.
3. **Closed stacks in `stacks.json`** – no new storage, but the whole file is rewritten on every navigation and would keep growing.

## Decision
Option 1. Each stack is a row with its fields as JSON (without its pages) and a row per page. A record is checked like `stacks.json` when it is restored. Pages carry the address history knows them by: history gives the picture, and tells stacks when the user deletes a page, clears history or a page names its canonical address.

## Consequences
- Addresses and titles of closed stacks and pages stay on disk, unencrypted, until the page is deleted from history, history is cleared or the stack is deleted there. Before, closing deleted them.
- A page deleted from history while it is open in a stack goes from the record when it is closed.
- Deleting a stack from the stack history doesn't delete its pages from history.
- There is no age limit; a page takes well under 1 KB.
