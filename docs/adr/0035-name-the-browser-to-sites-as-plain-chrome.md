# 0035. Name the browser to sites as plain Chrome

- Status: Proposed
- Date: 2026-12-29
- Features: app (every session)

## Context
Electron's default user agent carries two extra product tokens, `antimony-browser/<version>` and `Electron/<version>`. WhatsApp Web answers it with "WhatsApp works with Google Chrome 100+", although the engine is a current Chromium.

## Options considered
1. **Keep Electron's default** – honest about the app, but sites that check for known browsers turn it away.
2. **Drop the two tokens for every site** – the user agent Chrome sends for the same engine; sites can no longer recognise Antimony by it.
3. **Drop them only for listed sites** – a list to maintain, and each new site fails first.

## Decision
Option 2: `browserUserAgent` (`src/app/main/user-agent.ts`) sets `app.userAgentFallback` before any session exists. The Chromium version stays the real one, and client hints (`Sec-CH-UA`) stay Chromium's own: they say "Chromium", never "Google Chrome".

## Consequences
- Requests, `navigator.userAgent` and workers agree, in every session.
- An outdated engine still shows as outdated, so Electron has to be kept current.
- A site that also requires the "Google Chrome" brand in client hints still refuses Antimony. Google sign-in may be one; it is untested.
