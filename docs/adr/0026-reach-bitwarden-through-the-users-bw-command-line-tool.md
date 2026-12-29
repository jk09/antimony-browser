# 0026. Reach Bitwarden through the user's bw command-line tool

- Status: Superseded by 0033
- Date: 2026-12-27
- Features: passwords
- Spec: guarded-cedar-k7p3xw

## Context
Logins should also come from a Bitwarden vault. Bitwarden's Public API manages organisations, not vault items. The vault is end-to-end encrypted, so whoever reads it needs the master password or a session key.

## Options considered
1. **`bw` commands** – the user's own login, two-step included; official code does the cryptography. Each command starts a process (about a second).
2. **`bw serve`** – fast HTTP answers, but its help describes no authentication for local callers, so any program on the computer could read the unlocked vault.
3. **Our own client for Bitwarden's server API** – no tool to install, but undocumented for this use and we would own the cryptography and the login.

## Decision
Option 1. Commands run one at a time without a shell. The master password goes through the environment of the single `bw unlock` process, the session key through the environment, items through stdin. After unlocking, only ids, names, usernames and addresses stay in memory; a password is fetched when used. The vault locks after 15 minutes without use and on quit.

## Consequences
- The user installs `bw` and runs `bw login` once.
- Filling from Bitwarden takes a second or two.
- `bw unlock` ends sessions unlocked in a terminal.
- A program of the same user may be able to read a process's environment while it runs.
- Items set to ask for the master password again are left to Bitwarden's own apps.
