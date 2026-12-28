# passwords

Fills and saves logins, kept encrypted on this computer (behind Windows Hello on Windows) or in your Bitwarden vault, and lets sites use passkeys through the system's own dialog.

## Entry points
- UI: `ui/KeyButton.tsx` – the key beside the address bar on https and localhost pages, opens the native menu (File → Fill Login…, Ctrl/Cmd+Shift+L does too): logins matching the page, lock or unlock Bitwarden, generate, save, manage
- UI: `ui/PasswordsView.tsx` – the Passwords page, in the System stack (stacks), over the page area; leaving or closing it drops a revealed password (`/passwords`, File → Passwords…): unlock, search, show, copy, add, edit, delete (this computer only); `ui/SaveBar.tsx` – at the top of the assistant panel after a login was submitted
- IPC: `passwords:menu`, `status`, `list`, `save`, `delete`, `reveal`, `copy`, `generate`, `unlock`, `lock`, `answer-offer`, `request-open` (UI → main); `open`, `list-changed`, `offer-changed` (main → UI) – `ipc.ts`
- Main: `register` in `main.ts`; `main/local-store.ts` (`passwords.json`), `main/bitwarden.ts` (the user's `bw`: `BW_PATH`, PATH, install folders), `main/hello.ts` (Windows Hello through a fixed PowerShell script), `main/page.ts` (isolated world 1004); `select-webauthn-account` asks which account of a security key to use
- Main, for other features: `filledPassword(contents)` – whether the page still holds a filled password and shows it as text

## Invariants
- A login is offered only on its host or a subdomain, and filled only on https or localhost, in the main frame, on a menu choice, if the tab and origin are still the same – `shared/match.test.ts`, `main.test.ts › filling`, `shared/page-scripts.test.ts › fillLogin`
- Passwords on disk are encrypted; nothing is saved without real encryption (Linux `basic_text`) – `main/local-store.test.ts`
- Windows Hello guards logins on this computer, again after 5 minutes without use – `main.test.ts › Windows Hello`
- Secrets never appear in `bw` arguments, errors or logs; an unlocked vault is listed without passwords and locks after 15 minutes without use – `main/bitwarden.test.ts`
- The UI gets a password only on Show; a submitted one waits in main and is stored only on an answer – `main.test.ts › the chrome UI`, `› the offer to save a submitted login`

## Dependencies
- Features: stacks (`openSystemPage`, through its bridge), navigation (`getPage`, `onPageEvent`); used by agent (screenshots), history (sensitive pages), prompt (`/passwords`)
- Electron: `safeStorage`, `Menu`, `dialog`, `clipboard`; Node `child_process` (`bw`, Windows PowerShell)
- Stored data: `userData/passwords.json` (site, username and encrypted password; sites never to ask about)

## Security surface
- The page can read what is filled into it, and other programs of the same user can decrypt `passwords.json` (ADR 0025). Windows' clipboard history can keep a copied password.
- Main reads the login of a form the user submits, in every https page (ADR 0027). Web content gets no preload, IPC or permission.

## Feature flags
| Flag | Default | Owner | Remove by |
|---|---|---|---|
| – | | | |

Spec: guarded-cedar-k7p3xw, tidy-annex-v5k8rd · ADRs: 0025, 0026, 0027, 0031
