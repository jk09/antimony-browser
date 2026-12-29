# 0033. Support no particular password app

- Status: Proposed
- Date: 2026-12-29
- Features: passwords
- Spec: plain-keyring-h4w8tz
- Supersedes: 0026

## Context
Logins could also come from a Bitwarden vault through the user's `bw` tool (ADR 0026). That made one company's program part of the browser: its setup, states and errors showed for everyone, also without an account there. The owner doesn't want the browser to assume any third-party app.

## Options considered
1. **Remove it; logins are kept by the browser only** – one source, less code and no secrets passed to another process; people with a vault elsewhere keep it apart.
2. **Support several password apps behind one interface** – fair to all, but each needs its own tool, unlocking and tests.
3. **Keep Bitwarden but hide it until it is found** – less visible, still one favoured app.

## Decision
Option 1. Logins live in `passwords.json` as ADR 0025 describes. Password apps can still take part where Windows offers it: passkeys go through its dialog.

## Consequences
- Logins in a Bitwarden vault must be typed once to be saved here; there is no import.
- Nothing was stored for Bitwarden, so nothing is left behind.
