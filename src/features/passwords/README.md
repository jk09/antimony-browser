# passwords

Saves logins that worked, encrypted by the operating system on this computer, fills them by itself (after Windows Hello once per start on Windows), and lets sites use passkeys through the system's own dialog.

## Entry points
- Menu: File → Fill Login… (Ctrl/Cmd+Shift+L, `/menu file fill-login`) opens a native menu for https and localhost pages: logins matching the page, generate, save, manage
- UI: `ui/PasswordsView.tsx` – the Passwords page, in the System stack (stacks), over the page area; leaving or closing it drops a revealed password (`/passwords`, File → Passwords…): search, show, copy, add, edit, delete; `ui/SaveBar.tsx` – at the top of the assistant panel after a sign-in that worked
- IPC: `passwords:status`, `list`, `save`, `delete`, `reveal`, `copy`, `generate`, `answer-offer`, `request-open` (UI → main); `open`, `list-changed`, `offer-changed` (main → UI) – `ipc.ts`
- Main: `register` in `main.ts`; `main/local-store.ts` (`passwords.json`), `main/hello.ts` (Windows Hello through a fixed PowerShell script), `main/page.ts` (isolated world 1004, scripts in `shared/page-scripts.ts`); `select-webauthn-account` asks which account of a security key to use
- Main, for other features: `filledPassword(contents)` – whether the page still holds a filled password and shows it as text; `provideAssistantRunning` – agent says when it works

## Invariants
- Logins are filled, and offered to be saved, in the window of their page; the Passwords page and the menu's questions belong to the browser window and the window in use – `main.test.ts › fills and offers in the window of the page…`
- Filled by itself: only on exactly the saved origin, https or localhost, main frame, empty visible fields, no sign-up form, not while the assistant works; the login used last, or the one of the username on the page – `main.test.ts › a sign-in without a click`, `shared/page-scripts.test.ts › signInForm`
- The Fill Login menu also offers logins of the parent domain; nothing is filled if the tab or origin changed meanwhile – `shared/match.test.ts`, `main.test.ts › filling`
- Windows Hello: once per browser start before filling, not again by itself after a refusal; before showing or copying again after 5 minutes without use – `main.test.ts › a sign-in without a click`, `› Windows Hello`
- A login is offered only once its sign-in worked, and stored only on an answer; until then it waits in main – `main.test.ts › the offer to save a login that worked`
- Passwords on disk are encrypted; nothing is saved without real encryption (Linux `basic_text`) – `main/local-store.test.ts`
- The UI gets a password only on Show – `main.test.ts › the chrome UI`

## Dependencies
- Features: stacks (`openSystemPage`, through its bridge), navigation (`onPageArea`, `pageAreaOf`, `focusedPageArea`, `onPageEvent`); used by agent (screenshots, `provideAssistantRunning`), history (sensitive pages), prompt (`/passwords`)
- Electron: `safeStorage`, `Menu`, `dialog`, `clipboard`; Node `child_process` (Windows PowerShell)
- Stored data: `userData/passwords.json` (site, username, encrypted password, last use; sites never to ask about)

## Security surface
- The page can read what is filled into it, without a click too (ADR 0034); other programs of the same user can decrypt `passwords.json` (ADR 0025). Windows' clipboard history can keep a copied password.
- Main reads the login the user sends in every https page (ADRs 0027, 0034). Web content gets no preload, IPC or permission.

## Feature flags
| Flag | Default | Owner | Remove by |
|---|---|---|---|
| – | | | |

Spec: plain-keyring-h4w8tz, tidy-annex-v5k8rd, paired-beacon-w8n3qk · ADRs: 0025, 0027, 0031, 0033, 0034, 0036
