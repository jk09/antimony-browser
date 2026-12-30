# 0039. Translate pages in place with the selected model

- Status: Superseded by 0040
- Date: 2026-12-30
- Features: translate, agent, skills
- Spec: borrowed-tongue-r6k2wm

## Context
Users want to read a page in their language. Something has to translate, and the translation has to appear somewhere. Page content is untrusted, and so is what a model makes of it. Until now only the viewer (ADR 0037) changes what a page shows, and only on top of it.

## Options considered
1. **A translation service** (as Edge and Chrome use) – fast, but another company gets the text, and it needs a key or an undocumented address.
2. **Chromium's built-in Translator** – local, but Electron doesn't ship its models.
3. **The selected model, into the conversation** – the page is only read, but its layout, pictures and links are lost.
4. **The selected model, in place** – the page stays usable; slower, and costs model requests for the whole text.

## Decision
Option 4. Fixed scripts in isolated world 1006 collect the page's visible text by paragraph, with marks where a link or other element starts, and put the answers into the same text nodes with `Text.data`. So no element is added, moved or parsed from the answer, and the page's own handlers go on working. A passage whose marks come back changed is asked for again piece by piece, then left alone.

`translate_page` is a reading tool of the agent: it needs page access but no approval, both typed (`/translate`) and called by the model, because its only effect outside the conversation is text the user can bring back. Macros can't replay it.

## Consequences
- The text of the page goes to Anthropic through the user's CLI, as with `read_page`.
- A page can notice that its text changed, as with any browser's translation; an app that redraws itself shows its original text again until `/translate` is repeated.
- Links whose words the target language puts in another order can read clumsily, since elements never move.
- If long pages prove too slow, a smaller model for translation is the next thing to try.
