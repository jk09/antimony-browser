# 0028. Answer in the browser's language

- Status: Proposed
- Date: 2026-12-27
- Features: agent, link-summaries, appearance
- Spec: plain-compass-b7k2qd

## Context
The model chose the language of each answer, so an English question could get a Slovak answer beside English help. The owner asked for one language, English by default, tied to the browser's globalization settings. Antimony has no language setting; Chromium's locale (`app.getLocale()`, from the operating system or `--lang`) is the only one. The UI text exists only in English.

## Options considered
1. **Answer in the language of the request** – natural for the user, but answers then differ from the text around them, and the model still guesses.
2. **Answer in the locale's language** – follows the system, but on a Slovak system gives Slovak answers beside English text: the mix the owner reported.
3. **Answer in the locale's language if the UI is translated into it, else English** – always one language; other languages come with a translation.

## Decision
Option 3. `src/shared/language.ts` lists the languages the UI exists in and maps a locale to one of them. The system prompt, link summaries and theme names are told that language. The user can still ask for a text in, or translated into, another one.

## Consequences
- Someone who asks in Slovak gets an English answer until the UI is translated.
- A translation adds one entry to the list, and the assistant follows.
- Summaries of visited pages (history) stay in the page's language: they are search data, not part of the conversation.
