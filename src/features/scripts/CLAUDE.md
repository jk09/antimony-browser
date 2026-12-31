# scripts – agent notes

- The seal is several locks together (`main/seal.ts`, `contentPolicy`): never loosen one because another covers it. After an Electron upgrade, or for a new web API that can connect, add the way out to `routes` in `e2e/scripts.spec.ts`.
- `dnsPrefetchingEnabled=false` is a start switch of the page's process: no header or session setting replaces it.
- Everything `executeJavaScript` returns from the page is untrusted: validate it in `shared/requests.ts`. Never build code from it.
- `start` in `shared/document.ts` and `readForScript` are serialized with `toString()`: keep them self-contained.
- A new `browser.*` function must be declared in `needs`, counted in the line, and described in `run_script`'s description.
- Changing anything in the browser for a script needs the user's approval of a list (ADR 0051). A new kind of change goes into `changeKinds`, `parseChange`, `summarize` and `planChanges`, names what it touches in full, and never gets an "always allow".
