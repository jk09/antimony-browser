# 0023. Search history by words and meaning in one search

- Status: Accepted
- Date: 2026-12-27
- Features: history, agent
- Spec: joined-lookup-u4k9vd

## Context
The history panel had a Text / Meaning switch (ADR 0006) and the assistant's `search_history` a matching `mode` (ADR 0012). Users had to know which one would find a page, and each hid the other's results. The owner asked for one search. A search by meaning costs a model request of several seconds and sends titles, addresses, summaries and notes of up to 180 pages to the model, so running it on every keystroke is neither fast nor private.

## Options considered
1. **Words while typing, both on Enter** – instant and local while typing; the model gets history only on an explicit key press. Related pages need Enter, which a hint under the field says.
2. **Both after a pause in typing** – no key press, but half-typed queries send history to the model, and each pause costs a request.
3. **Embeddings computed locally** – both at once without a model request, but needs a shipped embedding model.

## Decision
Option 1. Enter shows the word matches at once and then one list merged by reciprocal rank fusion: pages high in either list come first, pages in both before pages in one. If the model fails, the word matches stay, with a notice. The panel keeps the model's last answer in memory to refresh the list after a note or a deletion. `search_history` loses `mode` and always runs the merged search.

## Consequences
- Every `search_history` call makes one extra model request; before, the assistant could avoid it with `mode: text`.
- What a search sends to the model is unchanged, but Enter in the search field now sends it, where in Text mode it didn't.
- If waiting for Enter proves unwanted, option 2 is a small change in `HistoryView`; it needs a new decision on privacy.
