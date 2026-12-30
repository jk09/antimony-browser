# translate

Translates the text of the open page in place, with its look and links as they are: `/translate [language]` (without one, into the browser's language) or a request in plain words; `/translate original` brings the original text back.

## Entry points
- UI: – (the built-in `/translate` in skills; the result is a line in the conversation)
- IPC: – (runs through `skills:run` or the assistant's `translate_page`)
- Main: `register` in `main.ts` – `provideTranslator` with agent; collects the page's text (≤ 60,000 characters a run), asks agent's `complete` in up to 4 requests at a time (~3,000 characters each) and puts each answer in as it comes. `main/model.ts` – the request and how its answer is read
- Page: `shared/page-scripts.ts` – `collectText` (visible text by paragraph, in or below the view first; not `pre`, form fields or text being edited; `code`, `translate="no"` only as context), `applyText`, `restoreText`, in isolated world 1006

## Invariants
- Only the data of existing text nodes changes: no elements are added or moved, and an answer is never read as HTML – `shared/page-scripts.test.ts › puts translated text in as text…`, `e2e/translate.spec.ts`
- `original` gives the page back as it was, without the model; another language starts from the original text – `shared/page-scripts.test.ts`, `e2e/translate.spec.ts`
- Text the page changed meanwhile, and a page loaded meanwhile, are left alone – `shared/page-scripts.test.ts › leaves alone…`, `main.test.ts › says why it stopped…`
- A passage without an answer or with changed `⟦n⟧` marks is asked for once more by its parts, then stays in the original – `main.test.ts › asks once more…`, `main/model.test.ts`
- Page text is marked untrusted, the language is a name of at most 40 letters, and the page script's answer is checked – `main/model.test.ts`, `main.test.ts`
- Stop or a failed request ends all requests; what is translated stays, and the same command goes on from there – `main.test.ts`, `shared/page-scripts.test.ts › stops at the limit…`

## Dependencies
- Features: agent (`complete`, `provideTranslator` from `main.ts`); skills ships the `/translate` built-in
- App: `browserLanguage` (`src/app/main/language.ts`)
- Electron: `executeJavaScriptInIsolatedWorld` (world 1006)
- Stored data: – (the original text stays in the page until it is left)

## Security surface
- IPC: –
- Web content: with page access on, the page's visible text goes to the selected model, and fixed isolated-world scripts change the page's text, which the page can notice (ADR 0038).

## Feature flags
| Flag | Default | Owner | Remove by |
|---|---|---|---|
| – | | | |

Spec: borrowed-tongue-r6k2wm · ADRs: 0029, 0038
