# passwords – agent notes

- `shared/page-scripts.ts` functions are serialized with `toString()`: self-contained, JSON arguments only.
- Never put a password in an error, a log line, a process argument or an event to the chrome UI; `reveal` is the only answer that has one.
- Don't add an assistant tool that lists, fills or returns logins without a new ADR.
- `HELLO_SCRIPT` is fixed text: never insert anything into it. It can't be tested on Linux; check changes on Windows.
- Anything new that captures a page or reads its text must ask `filledPassword` first.
