# 0049. Add pages to a request as context

- Status: Proposed
- Date: 2026-12-31
- Features: prompt, agent, history
- Spec: framed-basket-w4t9kc

## Context
ADR 0004 put page reading behind a switch visible in the prompt. The owner wants no switch there: a page is something the user adds to a request, like a file, and sees listed at the top of the prompt. Pages other than the one on screen should be possible too; most have no live view to read.

## Options considered
1. **Page access per request** – every item goes with its request. The assistant could then not follow a task over several requests without the page being added again.
2. **The page on screen as a lasting item, other pages as text from history** – page access keeps its meaning and only looks different; other pages need no loading.
3. **Load other pages when they are added** – current text, but it visits addresses unasked, or without the user's login.

## Decision
Option 2. The item "This page" is the `pageAccess` setting: it lasts, follows the page on screen in every window, and lets the assistant act with approval. Other pages are attachments of one request; main adds the text history stored at the last visit, also with history access off, because the user named the page. That text is untrusted page content and counts as having read a page.

## Consequences
- An added page can be older than what the site shows now; the assistant is told so.
- Private pages have no stored text, so only their address and title are sent.
- Everything else in ADR 0004 stays.
