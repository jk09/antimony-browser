# Feature Specification: Passwords the way Edge does them, without Bitwarden

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Save a login after a successful sign-in and fill it automatically next time; Bitwarden support removed |
| **Spec ID** | plain-keyring-h4w8tz |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-29 18:40 +01:00 |
| **Last updated** | 2026-12-29 19:10 +01:00 |
| **Affected features** | passwords, agent, prompt |
| **Target release** | – |
| **Related links** | Spec guarded-cedar-k7p3xw; ADRs 0025, 0026, 0027, 0033, 0034; PRs #123, #141 |

## 2. Summary

- **Problem statement:** The password manager depends on Bitwarden's command-line tool, and every fill takes a menu choice.
- **Desired outcome:** Antimony needs no other program. It offers to save a login once the sign-in worked, keeps it encrypted by Windows, and fills it by itself the next time.

## 3. Background and Context

- **Current behavior:** Logins come from an encrypted local file or from Bitwarden through `bw`. A submitted login is offered for saving at once, even if the password was wrong. Filling needs the key menu, and Windows Hello for local logins.
- **Motivation:** Requested by the owner: no third-party app, passwords handled as in Edge, stored locally with what Windows provides.

How Edge does it, and where Antimony stands (checked 2026-12-29):

| | Edge | Antimony today | After this change |
| --- | --- | --- | --- |
| Storage | Passwords encrypted with AES; the key is protected by DPAPI on Windows ([Microsoft](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-security-password-manager-security)) | The same: Electron `safeStorage` (Chromium's OSCrypt), key protected by DPAPI | Unchanged |
| Saving | Asks after sign-in ([Microsoft](https://support.microsoft.com/en-us/article/54fba061-1385-86ad-a62e-42350a9d77db)) | Asks on submit, right or wrong | Asks once the sign-in seems to have worked |
| Filling | By itself; a device sign-in first is optional ([Microsoft](https://learn.microsoft.com/en-us/deployEdge/microsoft-edge-browser-policies/primarypasswordsetting)) | On a menu choice, after Windows Hello | By itself, after Windows Hello once per browser start |
| Showing a password | May ask for the device PIN or password | Windows Hello | Unchanged |

What Windows offers for the storage:

| Option | Protects against | Doesn't protect against | Used |
| --- | --- | --- | --- |
| DPAPI through `safeStorage` | Other Windows users, a stolen disk or copied file | Programs running as the same user | Yes, as in Edge's documentation |
| Credential Locker | The same | The same: any desktop app of the user can read it ([Microsoft](https://learn.microsoft.com/windows/apps/develop/security/credential-locker)) | No, needs native code for no gain |
| App-Bound Encryption (Chrome) | Also most programs of the same user | Malware with administrator rights or inside the browser ([Google](https://security.googleblog.com/2024/07/improving-security-of-chrome-cookies-on.html)) | No, needs a service installed with administrator rights |
| A key held by Windows Hello | Also most programs of the same user | – | No: a prompt for every use, so no automatic filling, plus native code |

## 4. Goals

- Goal 1: Nothing in Antimony refers to or needs Bitwarden.
- Goal 2: A saved login is filled on its site without a click.
- Goal 3: Only a login that seems to have worked is offered for saving.
- Goal 4: The assistant, history and thumbnails still never get a password.

## 5. Non-Goals

- Importing or exporting passwords, sync, payment cards, filling inside iframes.
- Submitting the form by itself.
- Changes to passkeys: they stay with Windows' own dialog.

## 6. User Stories

- As a user, I want to sign in once and find the fields filled next time.
- As a user, I want no question about a password I mistyped.

## 7. Functional Requirements

1. **Removal.** `main/bitwarden.ts`, its IPC, menu items, unlock form, tests and fake are deleted. Logins no longer have a source. The vault in Bitwarden is not touched.
2. **Existing logins.** `passwords.json` keeps its format, so logins saved so far stay.
3. **Automatic filling.** When a sign-in form shows on a page whose origin is exactly the one a login was saved for, Antimony fills username and password. This includes forms that appear later without a page load. A field the user already typed in is left alone.
4. **Two-page sign-ins.** A page that asks for the username first gets it only in a field marked `autocomplete="username"`, so newsletter boxes stay empty. The password follows on the next page.
5. **Not filled automatically:** `http:` pages other than localhost, iframes, hidden fields, new-password fields, forms with more than one password field, subdomains of the saved site (the key menu still offers those), and any page while the assistant is running.
6. **Several accounts.** The one used last is filled; the key menu switches to another.
7. **Saving.** A submitted login waits in main until the sign-in seems to have worked: the page moved on and shows no password field, or the field is gone. Then the bar asks Save / Not now / Never for this site. If the password field is back, the login is dropped.
8. **Changed password.** The same bar offers Update when the username is known with another password.
9. **Windows Hello** is asked before the first fill after each browser start, as Jozef chose on 2026-12-29 (Edge fills without asking unless told otherwise). If it is declined, Antimony doesn't ask again by itself; picking a login in the key menu does. Showing or copying a password asks again after 5 minutes without use.

## 8. Non-Functional Requirements

- Performance: no script waits on pages without a saved login, beyond the existing submit watch.
- Reliability: a page that navigates between the check and the fill gets nothing.
- Security: the password leaves main only when a visible matching field exists on the exact origin. IPC stays validated through `ctx.ipc`. No preload or permission for web content.
- Privacy: a script on a signed-in site's own login page can read a filled password without a click. Today it needs the user's menu choice.
- Accessibility: as today.
- Platforms: Windows is the target. macOS uses the Keychain; Linux needs a keyring.

## 9. UX / UI Notes

- User flow: sign in once → Save → next time, Windows Hello if it is the first fill since the start → the fields are filled → press Sign in.
- Visual considerations: the save bar has one Save button; the Passwords page loses the Bitwarden section and the source tags.
- Edge cases: wrong password, sign-in by script, signing out and back in, two accounts, a tab switched while loading.

## 10. Technical Notes

- Proposed approach: a fixed isolated-world script resolves when a fillable form is visible (mutation observer), like the submit watch; main then fills it with the existing `fillLogin`. `passwords.json` gets an optional last-used time.
- Process split: as today; IPC loses `status` for Bitwarden, `unlock`, `lock` and the source.
- Dependencies: navigation, and agent for "is a run in progress". No npm packages.
- ADRs: one that drops Bitwarden (supersedes 0026) and one for filling without a click and for saving after success (supersedes parts of 0025 and 0027).
- Risks / unknowns: "worked" is a guess, as in every browser; a sign-in page that keeps a password field after success isn't offered, and Save This Login… covers it. Google may refuse to sign in at all in an embedded browser; untested.
- Open questions: –

## 11. Acceptance Criteria

- [x] No Bitwarden code, text, setting or test is left outside the old spec and ADRs.
- [x] After a successful sign-in and Save, the next visit has both fields filled without a click, also after a restart.
- [x] A wrong password is not offered; a changed one is offered as an update.
- [x] Nothing is filled in the cases of requirement 5.
- [x] A two-page sign-in is filled on both pages.
- [x] `passwords.json` contains no plain-text password, and logins saved before the change still work.
- [x] No password reaches a model request, history or a thumbnail.
- [x] Windows Hello is asked once before the first fill of a browser run; declining it fills nothing and it isn't asked again by itself.
- [ ] On Windows, the Windows Hello prompt appears for filling, showing and copying (manual check).

## 12. Testing / Verification

- Manual test plan, on Windows: sign in to a site, save, restart, see it filled; show a password with Windows Hello; try Gmail.
- Automated test coverage: unit tests for the scripts, the matching and the save decision; e2e with local one-page, two-page, script-rendered and failing sign-ins.
- Regression considerations: assistant screenshots, history capture, passkeys.

## 13. Rollout / Follow-up

- Rollout plan: one pull request.
- Follow-up work: –

## 14. Changes during implementation

- Sign-ins that submit no form (drawn by script, as on many large sites) are recognised too: Enter in a password field or a pressed button counts. This was not planned, but such sites would never have been offered.
- The username typed on the first page of a two-page sign-in is remembered for the second, so the saved login has one.
- The offer waits up to a minute for a sign-in to finish, then is dropped.
