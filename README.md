# Antimony

A minimal Chromium-based web browser, built on [Electron](https://www.electronjs.org/) with TypeScript and React.

![Antimony: the pages of the current tab as a tree on the left, a web page in the middle, and on the right the assistant's answer about that page above the prompt](docs/images/screenshot.png)

## What it is

Antimony is a desktop web browser organised around an AI assistant. On the left are the pages of the current tab, in the middle the page, and on the right a single prompt that takes addresses, commands and plain language.

**Who it is for:** people who spend their day in the browser and want to hand repetitive or multi-step web work to an assistant, without giving up control of what it does.

**Install on Windows:** download [Antimony-Setup.exe](https://github.com/jk09/antimony-browser/releases/latest/download/Antimony-Setup.exe) and run it. It installs for you only and needs no administrator rights. The installer is not signed yet, so Windows may warn: choose More info → Run anyway. When there is a newer version, a button at the top right of the window offers it; `/update` does the same.

**Status:** early-stage and under active development; see [docs/features.md](docs/features.md) for what exists today.

The assistant runs on the [Claude Code CLI](https://docs.claude.com/en/docs/claude-code) installed on your computer, with your own login. The sites and answers in the pictures here are made up.

## Tabs and pages

A **tab** is a collection of **pages**. Following a link adds a page to the tab you are in; an address typed into the prompt, or **Ctrl+T**, opens a new tab. On macOS use Cmd where this page says Ctrl, except for Ctrl+Tab, and Cmd+[ and Cmd+] for Alt+← and Alt+→.

### Pages: every step of the way, as a tree

![The tab a-weekend-in-lisbon with nine pages as a branching tree: A day trip to Sintra is highlighted as the page on screen, and The Moorish Castle, opened from it, is indented below](docs/images/tab-pages.png)

Each page hangs under the one it was opened from. Click any page to go back to it, then follow a different link: that starts a new branch, and the path you were on stays.

| To | Do this |
|---|---|
| Go to the page before or after | **Alt+←** and **Alt+→**, or the arrows in the ribbon |
| Walk the tree from the keyboard | **Ctrl+E**, then the arrow keys and Enter |
| Close a page; the pages opened from it move up | **×** or **Ctrl+W** |
| Close a page with everything opened from it | **Ctrl+Alt+W**; **Undo** brings it back for 10 seconds |
| Hide or show the list | **Ctrl+B** |

If you would rather give the page the full width, the button at the top right of the list turns it into a row of breadcrumbs; `+5` lists the other branches at that point.

![The same tab as breadcrumbs in one row above the page: A weekend in Lisbon, A day trip to Sintra, Pena Palace, with +5 and +1 for the other branches](docs/images/breadcrumbs.png)

### Tabs: all of them at a glance

![The overview of all tabs: six cards, each with a picture of its last page, a name, the number of pages and an icon, under a search field](docs/images/tabs-overview.png)

**Ctrl+Tab** opens an overview of all tabs, which stays until you pick one. Type part of a word to find a tab by its name, its pages or what they are about. From here you can also rename, recolour and close tabs, put them in folders, or open one in a window of its own (Shift+Enter). Each window has its own prompt and conversation.

Closed tabs aren't lost: `/history-tabs` shows every tab you ever had, and **Restore tab** brings one back with all its pages.

## The prompt

The address bar and the assistant are the same input. **Ctrl+Alt+I** puts the cursor in it, and **Ctrl+I** opens it over the middle of the page.

| An address | `/` for a command | `@` for a tab or page |
|---|---|---|
| ![Typing "bread" in the prompt suggests the address bread.example and the visited page Country loaf](docs/images/prompt-url.png) | ![Typing / lists the commands with a short description each, tagged Script or AI](docs/images/prompt-command.png) | ![Typing @ in a question lists the open tabs with their pages as a tree](docs/images/prompt-mention.png) |
| `wikipedia.org` opens the page in a new tab. Pages you visited are suggested while you type. | `/history bread` runs at once. **Script** does the same thing every time; **AI** asks the model. | `@night-trains-in-europe` alone goes to that tab. In a question it gives the assistant its pages. |

Anything else is a request in plain language:

- **Ask about what you are reading.** Choose **+** → **This page** and the page goes along with your questions, until you remove it. Other pages and files can be added the same way, or dragged in. The picture at the top shows such a question; links in the answer go to the pages.
- **Have things done.** The assistant can open, group and close tabs, search your history, and click and type in the page. It says what it is doing, and it clicks or types only after you allow it:

![The assistant fills in a search form for a night train from Paris to Lisbon: "Paris" was allowed and typed, and for "Lisbon" it asks, with Allow, Allow for this run and Deny buttons](docs/images/assistant.png)

- **Keep what you do often.** Ask for a macro ("open my trip pages with /trip"). It then replays instantly, without calling the model. `/skills` lists your macros with their steps, next to the built-in commands.

![The skills page with the macros /trip and /wiki, the steps they replay and Delete buttons](docs/images/macros.png)

The model is chosen in the prompt: Haiku, Sonnet or Opus, for speed or strength. `/help` explains any command.

## More it can do

- **Instant things in a ribbon.** Back, reload, page zoom, viewer mode and muting all pages are icons on top of the window; the other commands are in its folder buttons.
- **Pages without the clutter.** **F9** shows a page simplified: its text and pictures in one column, in the font, background and column width you choose. `/translate` opens a translation after the original.
- **Passwords.** Sign in once and save the login, and Antimony fills it in next time. Logins stay on your computer, encrypted by Windows, and Windows Hello asks before the first one is filled. Passkeys work through Windows too. The assistant never gets a password.
- **Memory you can search.** `/history` finds every page you visited by its address, the words it contained or what it was about. A note turns a page into a bookmark.

![The history search for "train": three pages with pictures and the matched words in bold, one with a pinned note](docs/images/history.png)

- **A map of where you went.** `/history-map` draws the pages you visited as groups (one site, or shared keywords) joined by the links you followed.

![The history map: pages in groups by site, with arrows for the links followed between them](docs/images/history-map.png)

- **A look that suits your eyes.** Describe what you need ("a light theme suitable for astigmatism") and pick from screenshots of themes that meet WCAG 2.2 AA contrast, on the welcome page at first launch or later with `/settings theme`. The welcome page also checks that the Claude Code CLI works.

![The welcome page on its Theme step: describe what you need or pick a preset such as light for astigmatism, dark with low glare or high contrast](docs/images/welcome.png)

## Privacy and security

Browsing history and settings stay on your device. Web pages run in sandboxed views with no access to the browser's internals. The assistant gets a page's content (through your Claude Code CLI) only when you add the page to the prompt, name its tab with `@`, or run a command that needs it, such as `/translate`. For a request it can also search your history and see the titles, addresses, notes and summaries of matching pages; `/history-access off` stops that. To find pages by topic, the title and the start of the text of pages you visit are also sent to Claude, except pages with password or card fields; `/history-topics off` stops that. Antimony stores no API key. The browser installed on Windows asks GitHub every 4 hours whether there is a newer version.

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
