# 0040. Give a translation a page of its own

- Status: Accepted
- Date: 2026-12-30
- Features: translate, stacks, history
- Spec: paper-twin-v4n8qs

## Context
ADR 0039 translates the open page in place. The owner wants the translation as a new page, so that going back shows the original. Stacks tell pages apart by address, and Chromium's session history holds one document's entries as well as separate loads.

## Options considered
1. **Load the page a second time and translate that** – two separate documents, but the site gets a second request, and a page behind a form or changed by scripts may come out different.
2. **Show a copy of the page under an address of the browser's own** – its scripts, sign-in and links would need special cases.
3. **A second history entry of the same document** (`history.pushState`), whose text follows the address – nothing is loaded again, and going back is immediate; the address needs a mark.

## Decision
Option 3. The translation's address is the page's with `translated=<language>` at the end of its fragment (`src/shared/translated-url.ts`), which no server sees. A page and its marked address are two pages of the stack, titled "<title>" and "<title> (<language>)". When a tab arrives at an address, translate puts the known translation in or the original text back.

How text is translated stays as in ADR 0039: the selected model, isolated world 1006, text nodes only, page access but no approval. Translations are remembered in memory, so only `/translate` and the assistant's tool ask the model, never an address by itself. This supersedes ADR 0039.

## Consequences
- Back, forward, the tab list and breadcrumbs work as for any page.
- After a restart nothing is remembered: the translated page shows the original text until `/translate` is repeated. Storing translations would fix that and needs a rule for deleting them with the history.
- A site that routes by fragment (`#/inbox`) sees the mark after a reload and may not know the address.
- A site is told about going back (`popstate`) with the state it had; one that redraws itself then loses nothing but its translation.
