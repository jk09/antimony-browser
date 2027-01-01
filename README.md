# Antimony

A minimal Chromium-based web browser, built on [Electron](https://www.electronjs.org/) with TypeScript and React.

![Antimony: a web page between the list of tabs with the current tab's pages on the left and the single prompt docked on the right](docs/images/screenshot.png)

## What it is

Antimony is a desktop web browser organised around an AI assistant instead of a toolbar. Where mainstream browsers add AI as a side feature on top of tabs, menus and settings pages, Antimony has a single prompt: type a URL to open a page in a new tab, `/command` to run a command, or plain language to ask the assistant to do something.

**Install on Windows:** download [Antimony-Setup.exe](https://github.com/jk09/antimony-browser/releases/latest/download/Antimony-Setup.exe) and run it. It installs for you only and needs no administrator rights. The installer is not signed yet, so Windows may warn: choose More info → Run anyway. When there is a newer version, a button at the top right of the window offers it; `/update` does the same.

**Who it is for:** people who spend their day in the browser and want to hand repetitive or multi-step web work to an assistant, without giving up control of what it does.

**What it offers**

- **One prompt for everything.** The location bar and the assistant are the same input, docked in a side panel so the page keeps its full size. Every application menu item is reachable from it too (`/menu`).
- **A ribbon for the instant things.** Back, reload, page zoom, viewer mode and muting all pages are icons on top of the window; the other commands are in its folder buttons.
- **An assistant that acts in the browser.** It can navigate, open tabs, read the page, click and type. Every page action needs your approval first.
- **Claude through your own Claude Code login.** The assistant runs on the [Claude Code CLI](https://docs.claude.com/en/docs/claude-code) installed on your computer; pick Haiku, Sonnet or Opus for speed or strength. A welcome page on first launch checks the CLI is installed and answering, and shows how to use the prompt and skills.
- **A look that suits your eyes.** Describe what you need ("a light theme suitable for astigmatism") and pick from screenshots of themes that meet WCAG 2.2 AA contrast; change it any time with `/settings theme`.
- **Memory you can search.** Every page you visit is stored once in a local database. Find it again by address, by the words it contained or by what it was about, and turn any page into a bookmark by adding a note.
- **Passwords.** Sign in once and save the login, and Antimony fills it in next time. Logins stay on your computer, encrypted by Windows, and Windows Hello asks before the first one is filled. Passkeys work through Windows too. The assistant never gets a password.
- **Macros.** Ask the assistant to store a sequence of browser actions as a `/name` command, then replay it instantly, without calling the model.
- **Pages without the clutter.** **F9** shows any page simplified: its text and pictures in one column, in the font, background and column width you choose.
- **Tabs as a tree.** Each tab's navigation is shown as a branching tree of breadcrumbs, so you can go back to any earlier page and follow a different link without losing the path you were on. The current page is highlighted in it; **Ctrl+E** and the arrow keys walk it. **Ctrl+Tab** opens an overview of all tabs and stays open until you pick one; type part of a word to find one by its name, its pages or what they are about.

The assistant works in the open: it says what it is doing, and every action on a page waits for your approval.

![The assistant reading a page and asking permission to type a search into it, with Allow, Allow for this run and Deny buttons](docs/images/assistant.png)

![A tab of 20 pages shown as a branching tree: guide lines join each page to the page it was opened from, and the open page is highlighted, with the keys to walk the tree below](docs/images/stack-tree.png)

![The overview of all tabs: cards with a picture, name, colour and icon, and a search field above them](docs/images/stack-overview.png)

`/history` searches every page you have visited by address or the words it contained (here, "sourdough" finds a page that only mentions it in passing), with matches marked; picking a page opens it in the tab it belongs to, which is brought back if you closed it, and a note turns a page into a bookmark.

![The history search for "sourdough": three matching pages with the matched words in bold and a pinned note on one of them](docs/images/history.png)

`/history-tabs` (or **Tabs** in `/history`) shows every tab you ever had, closed ones too, as a square with a few thumbnails, its name, number of pages and a short summary. A click shows pictures of all its pages; **Restore tab** brings it back with every page. The summary lists page titles until you press **Write summaries**, which sends names, page titles and sites to the selected model.

To see two tabs at once, open one in a window of its own: the button beside the tab's name, or Shift+Enter on its card in the overview. Its pages move there as they are; closing the window puts the tab back. Each window has its own prompt and conversation, about its own page.

The browser's own pages (`/history`, `/skills`, `/passwords`, `/settings theme`…) open in a tab of their own, **system**, the first in the overview. Switch to and from it like any other tab: the pages stay open until you close them.

`/history-map` draws the pages you visited as groups (one site, or shared keywords) joined by the links you followed, so you can see where a session went.

![The history map: four groups (kitchen, travel, cycling, programming) of pages, with arrows for followed links between pages and groups](docs/images/history-map.png)

Macros the assistant stores are listed on the `/skills` page with their parameters and the steps they replay, `{{parameters}}` marked; typing `/wiki lions` replays one instantly, without calling the model.

![The skills page listing macros /gh, /ns and /wiki with their parameters, numbered steps and Delete buttons](docs/images/macros.png)

On first launch a welcome page checks that the Claude Code CLI works, then lets you pick the model and a theme (here, describing what you need to get themes that meet WCAG 2.2 AA contrast):

![The welcome page on its Theme step: describe what you need or pick a preset such as light for astigmatism, dark with low glare or high contrast](docs/images/welcome.png)

**Privacy and security:** browsing history and settings stay on your device. Web pages run in sandboxed views with no access to the browser's internals, and the assistant sends page content to Claude (through your Claude Code CLI) only when you turn page access on. To find pages by topic, the title and the start of the text of pages you visit are also sent to Claude, except pages with password or card fields; `/history-topics off` stops that. Antimony stores no API key. The browser installed on Windows asks GitHub every 4 hours whether there is a newer version.

**Status:** early-stage and under active development; see [docs/features.md](docs/features.md) for what exists today.

## Develop

Requirements: Node.js 22 (`.nvmrc`) and git. Linux end-to-end tests without a display also need `xvfb-run`.

```sh
npm install
npm run dev        # start with hot reload
npm run check      # lint, format check, typecheck, unit tests
npm run test:e2e   # build and run Playwright against the app
npm run build      # production build into out/
```

Packages ([ADR 0020](docs/adr/0020-package-with-electron-builder-unsigned-built-in-ci-on-tags.md), config in `electron-builder.yml`):

```sh
npm run dist       # installable packages for this platform into dist/
npm run dist:dir   # unpacked app only (quick check)
```

Windows gets an NSIS installer, macOS a `.dmg` and `.zip` (Intel and Apple silicon), Linux an AppImage and a `.deb`. The **Package** workflow builds all of them on Windows, macOS and Linux runners when a pull request changes the packaging (or when run by hand) and attaches them to the run as artifacts. Builds are unsigned: on macOS open the app the first time with right-click → Open; on Windows choose "More info → Run anyway".

### Release a version

Tag the commit and push the tag ([ADR 0055](docs/adr/0055-release-the-windows-installer-from-a-tag-and-update-from-github.md)):

```sh
git tag v0.2.0 <commit>
git push origin v0.2.0
```

The **Release** workflow builds that commit's Windows installer with the tag's version, tests on a Windows runner that an older version updates to it, and publishes a GitHub release. Installed browsers find it within 4 hours. `v0.2.0-beta.1` makes a pre-release, which only pre-release versions update to. Creating the tag on GitHub's releases page works too; the installer is added when the workflow is done.

| Path | What |
|---|---|
| `src/app/main/` | Main process entry: window, security defaults, feature registration |
| `src/app/preload/` | Builds the `window.antimony` bridge from the features' bridges |
| `src/app/renderer/` | Chrome UI shell (React) |
| `src/features/<feature>/` | One folder per feature: `ipc.ts`, `main.ts`, `preload.ts`, `ui/`, tests, `README.md` |
| `src/shared/` | Types used by every process (bridge API, feature flags) |
| `e2e/` | Playwright end-to-end tests |
| `docs/` | [Architecture](docs/architecture.md), [features index](docs/features.md), [ADRs](docs/adr/), [specs](docs/specs/) |

## How work is done here

This repo uses the spec-driven Claude Code workflow from [jk09/claude-skills](https://github.com/jk09/claude-skills), adapted to this stack:

**spec → implement → ship**, with feature docs kept in sync with the code.

- `.claude/skills/spec` – write a spec in `docs/specs/`, get approval, set it `Active`.
- `.claude/skills/ship` – run checks, tick acceptance criteria, update docs, commit, open a PR.
- `.claude/agents/first-time-user` – an agent that plays someone new to Antimony, uses the prompt from the screen alone and reports where it got stuck.
- `.claude/skills/document-feature` – feature README, ADRs and `docs/features.md`.
- `.claude/skills/audit-features` – monthly check for sprawl, overdue flags and unrecorded security surface.
- Hooks (`.claude/settings.json`, Node scripts in `.claude/scripts/`): load the active spec at session start, install dependencies in cloud sessions, and block "done" while feature docs or the active spec lag the code. CI runs the same doc check on pull requests.

Rules for agents and humans: [CLAUDE.md](CLAUDE.md).

## License

[MIT](LICENSE). The viewer includes [Mozilla's Readability](https://github.com/mozilla/readability), licensed under the Apache License 2.0.
