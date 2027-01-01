# Feature Specification: Windows installer and updater

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | A Windows installer released by GitHub from a version tag, and an updater in the browser |
| **Spec ID** | rising-tide-m4k7wq |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2027-01-01 17:20 +01:00 |
| **Last updated** | 2027-01-01 17:20 +01:00 |
| **Affected features** | update (new), menu, agent, skills |
| **Target release** | 0.2.0 |
| **Related links** | spec sealed-crate-n6v2pk; ADR 0020, ADR 0055; PR https://github.com/jk09/antimony-browser/pull/225 |

**Status definitions:**
- **Draft:** The spec is being written or reviewed. The scope may still change.
- **Active:** The spec is approved and being implemented.
- **Done:** The feature is shipped. Record any changes from the spec in section 14.

## 2. Summary

- **Problem statement:** End users can't get Antimony: packages exist only as artifacts of a workflow run, and an installed copy never learns of a newer one.
- **Desired outcome:** jk09 tags a commit and GitHub publishes a release with a Windows installer. People download it from one fixed link, install it for themselves without administrator rights, and the browser tells them when there is a newer version and installs it.

## 3. Background and Context

- **Current behavior:** `package.yml` builds unsigned packages for three systems on `v*` tags and uploads them to the run. The Windows installer asks whether to install for everyone or one user.
- **Motivation:** Asked by Jozef on 2027-01-01.
- **Related issues or references:** ADR 0020 left releases and auto-update to a new ADR.

## 4. Goals

- A tag `vX.Y.Z` on any commit is all it takes to release that commit.
- The installer installs for the current user only.
- The browser checks for updates regularly and shows a reminder in the ribbon.
- `/update`, and the assistant when asked, update the browser too.

## 5. Non-Goals

- macOS and Linux releases and updates (`npm run dist` still builds their packages).
- Code signing: needs a certificate. Until then Windows SmartScreen warns on the first install.
- Updates without the user: nothing is downloaded before they ask for it.
- Windows on ARM (the x64 build runs there emulated).

## 6. User Stories

- As an end user, I want to download one file and run it, so that I have the browser without Node.js or administrator rights.
- As an end user, I want to see that an update is there and install it with a click.
- As the maintainer, I want to tag a commit and get a release.

## 7. Functional Requirements

1. Pushing a tag `vX.Y.Z` (or a pre-release such as `vX.Y.Z-beta.1`) runs `release.yml` on the tagged commit. The version comes from the tag, not from `package.json`. Any other `v*` tag fails with a readable message.
2. The workflow builds the Windows installer, tests it on Windows (requirement 9), and only then publishes a GitHub release with generated notes and the installer, its blockmap and the update file (`latest.yml`). Versions with a `-` become pre-releases.
3. The installer is always called `Antimony-Setup.exe`, so `releases/latest/download/Antimony-Setup.exe` is a link that stays valid.
4. The installer installs for the current user, into their profile, without questions and without administrator rights, and starts the browser. Uninstalling works through Windows settings and keeps the profile.
5. The installed Windows browser checks for a newer release shortly after it starts and every 4 hours. Background checks that fail stay silent.
6. When there is one, every window's ribbon shows **Update to X.Y.Z** at its right end. A click downloads it, with the progress in the button, which then reads **Restart to update**. A click on that closes the browser, installs the update and opens the browser again. A downloaded update is also installed when the browser is closed.
7. **Check for Updates** in the ribbon's More folder (and `/menu`) checks at once and shows the answer at the same place, also when there is nothing new or the check failed.
8. `/update` checks and downloads, and says in the conversation what happened; if the update is downloaded already, it restarts to install it. The assistant has the same as the tool `update_browser`, which asks for approval every time.
9. An automated test on a Windows runner installs an older build, lets it find the new one on a local server, updates with the ribbon's button and checks that the new version is installed and running.
10. Elsewhere (macOS, Linux, a source checkout) nothing is checked or shown, and `/update` says why.

## 8. Non-Functional Requirements

- Performance: the updater's code loads only in the installed Windows browser.
- Reliability: a failed download leaves the installed version as it is and can be tried again; unchanged parts are not downloaded again where possible.
- Security: updates come only from the releases of `jk09/antimony-browser` over HTTPS and are checked against the SHA-512 in the release's `latest.yml`. Without a signature, whoever can publish releases there can update every browser. Only the publishing job may write to the repository, and it runs no code of ours or from npm. Web content gets nothing.
- Privacy: a check asks GitHub for the latest release. No identifier is sent.
- Accessibility: the reminder is a ribbon button like the others, with its state in its name.
- Platforms: Windows x64.

## 9. UX / UI Notes

- User flow: see requirements 4–8.
- Visual considerations: the button is in the accent colour; in a narrow window only its icon stays.
- Edge cases: offline; a click while downloading does nothing; a second check while one runs joins it.

## 10. Technical Notes

- Proposed approach: `electron-updater` (ships in the app, ADR 0055), NSIS one-click installer, `publish: github` in `electron-builder.yml`.
- Process split: main holds the state and the updater; IPC `update:state`, `update:run` (UI → main), `update:state-changed` (main → UI).
- Dependencies: agent (`provideUpdater`), menu (the ribbon draws the button).
- Risks / unknowns: the tagged commit must contain `release.yml`, so commits from before this change can't be released.
- Open questions: –

## 11. Acceptance Criteria

- [ ] A `v*` tag builds, tests and publishes a release from the tagged commit, with its version.
- [x] The installer installs for the current user without elevation (test on a Windows runner).
- [x] An installed older version shows the reminder, downloads, restarts and is then the new version (test on a Windows runner).
- [x] The installed browser checks after its start and every 4 hours, silently when that fails.
- [x] `/update` and Check for Updates work and say what happened; the assistant's tool asks first.
- [x] Nothing shows outside the installed Windows browser.

## 12. Testing / Verification

- Manual test plan: after the first release, install it from the fixed link; tag a second one and update.
- Automated test coverage: unit tests for the states, schedule, tool and ribbon; an end-to-end test of the button's place in every window width; `scripts/test-update.mjs` on a Windows runner, on pull requests that touch packaging or the updater and before each release.
- Regression considerations: `npm run dist` on the other systems.

## 13. Rollout / Follow-up

- Rollout plan: merge, then tag `v0.2.0`.
- Follow-up work: code signing; macOS and Linux.

## 14. Changes during implementation

- Built before the spec was approved; approved by merging PR #225. Downloading only on a click was Claude's choice.
- A tag made on GitHub's releases page creates the release before the workflow runs; the workflow then adds the installer to it.
- The ribbon's button shows only its icon in windows narrower than 1040 px.
- On PR #225 a Windows runner installed 0.0.1, updated it to 0.1.0 through the ribbon's button and uninstalled it. The first criterion waits for the first real tag.
