# Feature Specification: Password manager with Windows and Bitwarden logins

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Fill and save logins from an encrypted Windows store and from Bitwarden; passkeys through Windows |
| **Spec ID** | guarded-cedar-k7p3xw |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-27 18:45 +00:00 |
| **Last updated** | 2026-12-27 19:00 +00:00 |
| **Affected features** | passwords (new), navigation, agent, prompt, history |
| **Target release** | – |
| **Related links** | ADRs 0004, 0009, 0015, 0019; ADRs 0025–0027; PRs #121 (address bar over the page), #123 |

## 2. Summary

- **Problem statement:** Antimony can't save or fill logins, so every sign-in means typing or copying a password.
- **Desired outcome:** A key button fills the login for the current site from this PC or from Bitwarden, new logins can be saved to either, and passkeys work through Windows' own dialog. The assistant never sees a password.

## 3. Background and Context

- **Current behavior:** Nothing is stored or filled. The assistant already refuses to type into password fields, and history keeps no text or pictures of pages with password fields.
- **Motivation:** Requested by the owner: a password manager based on Windows passkeys or current Windows password management, and on the Bitwarden API.

What each source offers today (checked 2026-12-27):

| Option | Finding | Used |
| --- | --- | --- |
| Windows passkeys (Windows Hello) | Users report `navigator.credentials` works in Electron on Windows ([issue 24573](https://github.com/electron/electron/issues/24573)). Windows 11 also lets passkey managers such as Bitwarden plug into its dialog ([Microsoft](https://learn.microsoft.com/en-us/windows/apps/develop/security/third-party)). In a test on Linux with a virtual authenticator, Antimony's deny-all permission handlers did not block passkeys. | Yes, for passkeys |
| Windows data protection (DPAPI) through Electron `safeStorage` | Built in, no npm package. Protects from other Windows users, not from other apps of the same user ([Electron](https://www.electronjs.org/docs/latest/api/safe-storage)). | Yes, for passwords on this PC |
| Windows Hello prompt (`UserConsentVerifier`) | Callable from desktop apps ([Microsoft](https://learn.microsoft.com/uwp/api/windows.security.credentials.ui.userconsentverifier)); Electron has no API for it. | Yes, before a password is used |
| Windows Credential Locker | Any desktop app of the user can read all lockers ([Microsoft](https://learn.microsoft.com/windows/apps/develop/security/credential-locker)), so no safer than DPAPI, and it needs native code. | No |
| Bitwarden Public API | Organisation management only; it can't manage vault items ([Bitwarden](https://bitwarden.com/help/public-api/)). | No |
| Bitwarden CLI `bw serve` (Vault Management API) | A local web server for the unlocked vault. Its help documents only a block on requests with an `Origin` header, no authentication ([Bitwarden](https://bitwarden.com/help/cli/)), so other programs on the PC could read the vault. | No |
| Bitwarden CLI commands (`bw`) | Same vault operations without an open port; the session key stays in Antimony. | Yes |

## 4. Goals

- Goal 1: Fill the username and password of the current site in two clicks, from this PC or Bitwarden.
- Goal 2: Offer to save or update a login after it is submitted.
- Goal 3: Let sites use passkeys through Windows.
- Goal 4: Keep passwords away from the assistant, the model, history and thumbnails.

## 5. Non-Goals

- Antimony storing or syncing passkeys itself, or registering as a Windows passkey provider.
- Filling without a click, filling inside iframes, payment cards and identities.
- Importing password exports; Bitwarden login, two-step setup, organisations and folders.
- A Windows Hello prompt on macOS or Linux.

## 6. User Stories

- As a user, I want to click the key and pick my account so that I'm signed in without typing.
- As a Bitwarden user, I want my existing vault in Antimony so that I don't keep passwords twice.
- As a user without Bitwarden, I want logins saved on my PC behind Windows Hello.

## 7. Functional Requirements

1. **Key button.** The address bar shows a key when the page has a password field. It opens a native menu with the matching logins (username and source), "Unlock Bitwarden…", "Generate password", "Save this login…" and "Manage passwords". File menu → Passwords offers the same and has a shortcut.
2. **Matching.** A login matches when the page's host equals the saved host or is a subdomain of it. Bitwarden's `exact` and `never` match settings are respected; its regular-expression and starts-with rules are not matched.
3. **Filling.** Only on a menu choice, only in the main frame, only on `https:` or localhost. The script checks the origin and finds the fields in the same step that sets them, so a page that navigated meanwhile gets nothing. It never submits. Two-page sign-ins (username first) are filled one page at a time.
4. **This PC.** Logins are stored in `userData/passwords.json`, each password encrypted with `safeStorage`. On Windows, Windows Hello is asked before the first fill, reveal or copy, then again after 5 minutes without use. If Hello isn't set up, Antimony says so and asks before continuing without it.
5. **No weak storage.** Where `safeStorage` is unavailable or reports `basic_text` (Linux without a keyring), saving on this PC is off, with the reason shown.
6. **Bitwarden.** Needs `bw` installed and logged in by the user (`bw login`, done in their terminal). Antimony finds `bw` like it finds `gh` (`BW_PATH`, PATH, install folders) and shows the missing step otherwise.
7. **Unlocking.** The master password is typed into the Passwords page, passed to `bw unlock` through an environment variable of that one process, and dropped. The session key stays in main-process memory. The vault locks after 15 minutes without use, on "Lock now", and on quit.
8. **Bitwarden data.** After unlocking, Antimony keeps only item ids, names, usernames and addresses in memory. The password is fetched for the one item being filled. New and changed items are sent on stdin, never as command-line arguments.
9. **Offer to save.** When a login form is submitted with a login that is new or has a different password, a bar at the top of the assistant panel asks "Save login for example.com?" with Bitwarden / This PC / Not now / Never for this site. Nothing is stored before a choice.
10. **Passwords page.** `/passwords` lists logins by site with source, search, reveal, copy, edit and delete. Copied passwords are cleared from the clipboard after 30 seconds if still there. Bitwarden items can be filled, added and updated here; deleting them stays in Bitwarden.
11. **Passkeys.** Sites use Windows' dialog. When a security key holds several accounts, Antimony shows a chooser (`select-webauthn-account`); without it Electron cancels the request.
12. **Assistant.** It gets no password tool. `/passwords` output, the unlock field and the save bar never enter the conversation. While a page holds a password Antimony filled and a field shows it as plain text, the assistant's `screenshot` tool is refused.
13. **History.** A page that Antimony filled counts as sensitive for that visit, also if its password field is switched to plain text: no text, summary, screenshot or thumbnail.

## 8. Non-Functional Requirements

- Performance: no `bw` process until Bitwarden is used. `bw status` took about 1.2 s here, so filling from Bitwarden shows progress.
- Reliability: `bw` calls have a 30 s timeout; a corrupt store file is set aside, not overwritten (`json-store`).
- Security: all IPC through `ctx.ipc` with validated arguments. A password crosses to the chrome UI only on reveal. Child processes get fixed arguments and no shell. Errors never contain secrets. Web content gets no preload, permission or IPC.
- Privacy: the page itself can read what is filled into it, as in every browser. The Windows Hello prompt is a check in Antimony; it does not add encryption, so malware running as the user could still read logins stored on this PC.
- Accessibility: native menus; labelled fields; the save bar is announced and reachable by keyboard.
- Platforms: Windows is the target. Bitwarden works on all three; "This PC" uses the Keychain on macOS and a keyring on Linux.

## 9. UX / UI Notes

- User flow: open a sign-in page → key → account → Windows Hello if due → fields filled → user submits.
- Edge cases: no match (menu offers Save and Manage); several accounts; `bw` logged out during use; a tab switch while Hello is open cancels the fill.

## 10. Technical Notes

- Proposed approach: `src/features/passwords/` with `shared/match.ts`, `shared/page-scripts.ts`, `main/local-store.ts`, `main/bitwarden.ts`, `main/hello.ts` (a fixed PowerShell script, so no native module), `ui/PasswordsView.tsx`, `ui/SaveBar.tsx`.
- Process split: secrets, `bw` and Hello in main; the UI gets logins without passwords (`passwords:list`) and events (`passwords:changed`, `passwords:save-offered`).
- Submitted logins: a fixed isolated-world script returns a promise that resolves on `submit`, so the page needs no preload.
- Dependencies: navigation (active page, key button), history (sensitive mark), agent (screenshot check). No npm packages. ADRs: storing credentials in Antimony (narrows the "stores no credentials" position of 0009, 0015 and 0019), the Bitwarden CLI, and reading submitted logins from pages.
- Risks / unknowns:
  - The promise-on-submit approach delivered the password in both submits observed in a quick test, but that test then stalled. It is built and tested first; if it isn't reliable, "Save this login…" in the key menu replaces the automatic offer.
  - The Windows Hello window may open behind Antimony when started through PowerShell.
  - `bw unlock` invalidates earlier session keys, so a terminal session unlocked with `bw` must unlock again.
  - Scripted sign-ins without a form `submit` event don't trigger the save offer.
- Open questions: –

## 11. Acceptance Criteria

- [x] The key menu lists only logins matching the page and fills the chosen one; other hosts, iframes, `http:` pages and pages that navigated get nothing.
- [x] A submitted new or changed login is offered once and stored only after a choice; "Never" is remembered.
- [x] `passwords.json` contains no plain-text password; saving is refused with `basic_text`.
- [ ] On Windows, filling from this PC asks Windows Hello, and a cancelled prompt fills nothing.
- [x] With a fake `bw`, unlock, list, fill, create, update and lock work, and no secret appears in arguments, logs or errors.
- [x] No password reaches a model request: checked in tool results, screenshots and the conversation.
- [x] A filled page leaves no text, summary, screenshot or thumbnail in history.
- [x] Creating and using a passkey works with a virtual authenticator.

## 12. Testing / Verification

- Automated: unit tests for matching, store, `bw` calls and page scripts; e2e tests against local pages with a fake `bw` and a virtual authenticator.
- Manual, on Windows with a real Bitwarden account (cloud sessions run Linux and can't reach Bitwarden, so none of this can be tested there):
  1. Windows Hello appears in front, and cancelling it fills nothing.
  2. Create and use a passkey on webauthn.io, with Windows Hello and with Bitwarden as the passkey manager.
  3. Unlock the real vault, fill, save and update a login.
- Regression considerations: address bar layout, assistant screenshots, history capture.

## 13. Rollout / Follow-up

- Rollout plan: two pull requests under this spec. First filling, both sources, the Passwords page, passkeys and the assistant and history rules; then the offer to save.
- Follow-up work: importing password exports, one-time codes from Bitwarden, filling in iframes.

## 14. Changes during implementation

- One pull request instead of two: the submit script proved reliable (8 of 8 submits in the e2e test), so the offer to save ships with the rest.
- The key shows on every https or localhost page, not only where a password field was found. Two-page sign-ins ask for the username first, and forms added late would have been missed.
- The Windows Hello acceptance criterion stays open: it needs the manual check on Windows in section 12.
- The conversation has nothing to filter: passwords are handled only by the Passwords page, the save bar and native dialogs, none of which the assistant can read.
- An unanswered offer to save is dropped after 5 minutes. The assistant panel shows itself for an offer, as it does for approvals.
- Bitwarden items set to ask for the master password again are not filled; Antimony points to Bitwarden's app.
