# agent – agent notes

- `shared/page-scripts.ts` functions are serialized with `toString()` and run in the page: keep each one self-contained (no imports, helpers or outer variables inside), JSON arguments only. `page-scripts.test.ts › scriptSource` checks this.
- Add or change a tool in `shared/tool-specs.ts` only; `description` is read by the model, `summary`, `ask`, `returns`, `approval` and `examples` by the user in `/help`. `approval` is text: the rule itself is in `Agent.callTool`, keep both in step.
- Text for the user never tells them to type a tool's name; give the `/command` or the words to ask with. After changing help, prompts or messages, run the `first-time-user` agent.
- Core functions need a tool here as well as a ribbon command (ADR 0046): both call the same function of the feature. Going back and forward, reloading and stopping stay `skillOnly`: macro steps, never offered to the model.
- Never run model-provided code in a web page, main or the chrome UI; add a fixed script instead. It runs only in scripts' sealed page, through `run_script` (ADR 0051), whose data never goes back to the model.
- Keep `SYSTEM_PROMPT` and the tool list stable; per-turn state goes in the user message's `<browser_state>`.
- New page-reading tools are `kind: 'read'`, anything with side effects is `kind: 'action'` (approval). `kind: 'history'` needs no page access but must still set `flags.readPage`; gate with `needsPageAccess`, not `kind !== 'navigation'`.
- The CLI owns the model loop. Every tool the CLI calls must go through `Agent.callTool` (never execute tools in `mcp-server.ts`), and never pass an API key or the user's CLI setup to the CLI (`cliEnv`, `--tools ""`, `--setting-sources ""`, `--strict-mcp-config`).
- `kind: 'stack'` tools act on stacks by name and on their folders by path and never load a URL the model chose (that is why switching needs no approval); keep `close_stack` and `close_page` approved and, with `rename_stack`, out of macros.
- `kind: 'import'` tools read local files: the model-called form is always approved (never covered by `allowAll`), and the result goes back as one line, never the file's content (ADR 0017).
- Macros are data – replayable tool calls checked with `checkStep` – or a script that only ever runs in the sealed page (ADR 0051); what the user types is never put into its code. `kind: 'macro'` tools touch neither the page nor the browser; keep their approval-after-reading rule (`steeredMacro`) when adding new ones.
- The CLI is the only backend (ADR 0015): don't add another model client or store an API key without a new ADR.
- Answers can carry text of web pages: never use marked's HTML output or `dangerouslySetInnerHTML` for them; a new kind of token gets a case in `ui/Answer.tsx` (ADR 0043).
