# 0032. Prepare what pages are about for the search over all stacks

- Status: Accepted
- Date: 2026-12-29
- Features: history, stacks, prompt
- Spec: lofty-gallery-m7r2xd

## Context
The overview of all stacks finds a stack by what its pages are about while the user types, so nothing can be asked of a model or read from whole page texts at that moment: 50 stacks can hold thousands of pages. So far page content goes to a model only when the user turned `/history-summaries` on or asks for something (ADRs 0006, 0023, 0030).

## Options considered
1. **Key words from the page's text, on this computer** – nothing is sent, but only words the page uses are found.
2. **Option 1, and topics named by the selected model in the background** – also finds broader terms and synonyms; sends the title, description and first 2,000 characters of every visited page.
3. **Embeddings** – find related words without a list of them, but need a shipped model and aren't a plain, predictable text match.

## Decision
Option 2, chosen by the owner on 2026-12-29. When a page is read, history stores its 60 most used words in `topics`, and puts it in line for the model. One request a minute asks about up to 8 pages; a page is asked about once, and again when its text changed and its topics are a week old. The search compares text only. `/history-topics off` stops the requests and empties the line; the local words stay.

This is an exception to the rule that nothing about a page goes to a model without a request. It covers topics only: history search, Recall and stack summaries keep their rules.

## Consequences
- Browsing uses the user's Claude allowance: about one short request per minute of visiting new pages.
- Pages with password or card fields, or holding a password Antimony filled, are never sent, and addresses never are. Other private pages (mail, documents) are, unless topics are off.
- Pages visited before get local words at the next start, and the model's topics when they are visited again.
- Topics go with their page when it is deleted or history is cleared.
- `history.sqlite` is at schema 3; an older Antimony refuses it and starts a new history, setting this one aside.
