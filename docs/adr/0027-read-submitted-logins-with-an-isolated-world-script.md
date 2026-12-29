# 0027. Read submitted logins with an isolated-world script

- Status: Accepted (what counts as a sign-in and when it is offered superseded by 0034)
- Date: 2026-12-27
- Features: passwords
- Spec: guarded-cedar-k7p3xw

## Context
Offering to save a login means knowing what was submitted. Web pages get no preload and no IPC, and that must stay so.

## Options considered
1. **A fixed isolated-world script whose promise resolves on `submit`** – the result returns over the channel `executeJavaScriptInIsolatedWorld` already has; the page can't see it. Misses sign-ins that don't submit a form.
2. **A preload for pages** – sees everything reliably, but gives web content a bridge to the app.
3. **Reading request bodies with `webRequest`** – no script, but every site encodes logins differently and all form data would pass through.

## Decision
Option 1, in the active page on https or localhost only. Only events the browser itself fired count. The login stays in the main process until the user answers, at most 5 minutes; the chrome UI gets the host and username.

## Consequences
- Main sees the password of every form submitted in the active page, for as long as it takes to compare it with saved ones or to be answered.
- Sign-ins by script without a form, in iframes, or sent before the page finished loading aren't offered; Save This Login… in the key menu covers the first and last.
- A wrong password is offered too, since success can't be told apart.
