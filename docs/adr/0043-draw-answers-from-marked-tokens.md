# 0043. Draw the assistant's answers from the tokens of marked

- Status: Proposed
- Date: 2026-12-30
- Features: agent
- Spec: clickable-heron-q4v7md

## Context
The model writes Markdown, and the conversation showed it as it was written. Jozef asked to show it formatted, with links to click. An answer can carry text from web pages or the history, so its Markdown is untrusted, and it is shown in the chrome UI, which can call the browser's IPC. Another feature also needs the pages an answer names.

## Options considered
1. **A parser of our own** – no package, but nested lists, emphasis, tables and addresses with brackets are easy to get wrong.
2. **A Markdown-to-HTML library with a sanitiser** – the usual way; two packages, and untrusted text becomes markup in the chrome UI.
3. **react-markdown** – draws React elements, but brings dozens of packages.
4. **The lexer of `marked`, drawn by our own React component** – one package without dependencies; only the kinds of token we list become elements.

## Decision
Option 4, with `marked` 18 (MIT, no dependencies). `shared/answer.ts` uses its lexer only, never its HTML. `ui/Answer.tsx` draws each token; HTML shows as text, images are not loaded, and only http(s) addresses and names of open stacks and pages become links, each followed by its site if its words don't say it.

The Markdown text stays the only thing an answer carries. Pages are written in it as `@stack`, `[title](@stack/ref)` or `[title](https://…)`, and `answerRefs` reads them back.

## Consequences
- The package is bundled into the chrome UI (about 75 kB before the bundler trims it).
- A link is only as good as what the model wrote: a wrong name stays plain text, but a wrong web address is still a link.
- A stack renamed after the answer is no longer found, so its name turns into plain text.
