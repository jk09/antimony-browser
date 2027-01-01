# 0055. Release the Windows installer from a tag and update from GitHub releases

- Status: Accepted
- Date: 2027-01-01
- Features: update, menu, agent, skills
- Spec: rising-tide-m4k7wq

## Context
ADR 0020 builds unsigned packages but leaves releases and auto-update open. End users need a file to download and a browser that keeps itself current; the maintainer wants to tag a commit and have GitHub do the rest. Windows comes first. There is no certificate and no server of our own; the repository is public.

## Options considered
1. **electron-updater with NSIS and GitHub releases** – the counterpart of electron-builder, which we use: checks the SHA-512 of what it downloads, fetches only changed blocks, needs no server. Ships an npm package (MIT; with its dependencies 570 kB bundled).
2. **Electron's `autoUpdater` with update.electronjs.org** – nothing to ship, but needs Squirrel.Windows or MSIX instead of NSIS and a third party that learns of every check.
3. **Our own updater over the GitHub API** – no package, but download, resume, verification and replacing a running program are ours to get right.
4. **winget or the Microsoft Store** – no updater, but not "download and run", and a review for every release.

## Decision
Option 1. `electron-updater` is a dev dependency bundled by Vite into a chunk of its own that only the installed Windows browser loads. `.github/workflows/release.yml` runs on `v*` tags: the version comes from the tag, a Windows runner builds the installer and uses it to update an older build, then a second job publishes the release. The installer is one-click and always for the current user (ADR 0020's let the user choose), and has the same name in every release, so one link always gives the newest. Nothing is downloaded until the user presses the ribbon's button, runs `/update` or allows the assistant to.

ADR 0020 stays for the packages themselves; its "no auto-update", its artifacts on tags and its installer's choices are replaced by this.

## Consequences
- Releasing is `git tag v0.2.0 <commit>` and `git push origin v0.2.0`. Only commits that contain `release.yml` can be released.
- Unsigned: SmartScreen warns on the first install, and the updater can check only that a download is the one the release names, not who made it. Whoever can push tags or edit releases in the repository can update every installed browser, so those accounts need two-factor sign-in, and `v*` tags are worth a protection rule. A certificate would fix both (then set `publisherName`).
- The publishing job alone may write to the repository and runs neither our code nor npm's.
- Every installed browser asks github.com for the newest release at its start and every 4 hours; GitHub sees its IP address. electron-updater's installation id is not sent.
- macOS would need signing before it can update itself.
