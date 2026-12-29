# 0034. Fill saved logins without a click, and offer only logins that worked

- Status: Accepted
- Date: 2026-12-29
- Features: passwords, agent
- Spec: plain-keyring-h4w8tz
- Supersedes: when Windows Hello is asked in 0025; what counts as a sign-in and when it is offered in 0027

## Context
Every fill took a choice in the key menu and Windows Hello after 5 idle minutes, and wrong passwords were offered for saving. The owner wants it to work as in Edge: sign in once, find the login filled next time. Edge fills by itself and can ask for the device sign-in first. The storage already matches what Microsoft documents for Edge: AES, with the key protected by DPAPI.

## Options considered
1. **Fill when a visible sign-in form appears, Windows Hello once per browser start** – no clicks; a script on the site's own page can read what was filled without the user doing anything.
2. **Fill without Windows Hello** – Edge's default, but anyone at the unlocked PC gets signed in.
3. **Keep the menu** – the safest, not what was asked.

## Decision
Option 1, chosen by the owner. By itself, Antimony fills only on exactly the origin a login was saved for, on https or localhost, in the main frame, in empty visible fields, never in sign-up or change-password forms, and never while the assistant works. A declined Windows Hello isn't asked again until the user picks a login. A sign-in is a submitted form, Enter in a password field or a pressed button; it is offered only once the page, or the one after it, stops asking for a password.

## Consequences
- Malicious script on a site's own sign-in page can take the saved password on load.
- After the first Windows Hello, saved logins are filled until the browser is closed, also if the user walks away.
- "Worked" is a guess: a site that shows a password field after signing in isn't offered; one that hides it on failure is offered wrongly.
- The assistant could press a sign-in button on a page filled before it started; its page actions still need approval.
