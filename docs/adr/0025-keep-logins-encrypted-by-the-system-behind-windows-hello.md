# 0025. Keep logins encrypted by the operating system, behind Windows Hello

- Status: Accepted (when Windows Hello is asked superseded by 0034)
- Date: 2026-12-27
- Features: passwords, agent, history
- Spec: guarded-cedar-k7p3xw

## Context
So far Antimony stored no credentials (ADRs 0009, 0015, 0019). A password manager has to, for users without Bitwarden. On Windows the candidates are its passkeys, DPAPI, the Credential Locker and Windows Hello. The browser also has an assistant that reads and captures pages.

## Options considered
1. **`safeStorage` (DPAPI on Windows) with a Windows Hello prompt** – built into Electron, no native module; protects from other users, not from programs of the same user. Hello is a check, not a key.
2. **Windows Credential Locker** – any desktop program of the user can read every locker, so it is no safer, and needs native code.
3. **A key held by Windows Hello** – would tie decryption to the user's presence, but needs a native module and a recovery path for lost keys.

## Decision
Option 1. Each password is encrypted in `passwords.json`; Windows Hello is asked through Windows PowerShell with a fixed script. Without real encryption nothing is saved. Passkeys stay entirely with Windows. The assistant gets no password tool, takes no screenshot while a filled password shows as text, and history treats such a page as sensitive.

## Consequences
- Malware running as the user can read the logins, as with other browsers that rely on DPAPI.
- `passwords.json` can't be moved to another computer or Windows user.
- PowerShell takes a moment to start, and a policy that blocks it means Hello counts as declined or missing.
- Site names and usernames are not encrypted.
