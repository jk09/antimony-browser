# Antimony

A minimal Chromium-based web browser, built on [Electron](https://www.electronjs.org/) with TypeScript and React.

**The browser you can talk to.** Antimony keeps every step of your browsing in view and puts one prompt beside the page: type an address, a command, or simply what you want.

![Antimony: on the left the pages of the tab lisbon-trip as a tree, in the middle the Wikipedia article on Sintra, and on the right the assistant's answer about what to see there, above the prompt](docs/images/screenshot.png)

**[Download for Windows](https://github.com/jk09/antimony-browser/releases/latest/download/Antimony-Setup.exe)** – installs for you only, without administrator rights. The installer is not signed yet, so Windows may warn: choose More info → Run anyway. Antimony tells you when there is a newer version.

The assistant is Claude, through the [Claude Code CLI](https://docs.claude.com/en/docs/claude-code) on your computer and your own login. Antimony is at an early stage and under active development.

## Never lose your way back

Planning a trip, comparing products, reading up on a topic: one link leads to the next, and the page you need was ten clicks ago. In Antimony a **tab** holds a whole collection of **pages**, drawn as a tree of where you went. Go back to any page and follow another link, and the path you were on stays.

![The tab lisbon-trip with six pages as a tree: from Lisbon to Alfama, Baixa and Sintra, and from Sintra to the Castle of the Moors and Pena Palace](docs/images/tab-pages.png)

One topic, one tab. The overview shows all of them with pictures, and finds the right one by its name, its pages or what they are about. Group tabs in folders, or give one a window of its own. A tab you closed can be brought back with all its pages.

![The overview of all tabs: lisbon-trip, night-trains, baking, bicycles, garden and film-noir, each as a card with a picture of its last page, under a search field](docs/images/tabs-overview.png)

## One prompt for everything

There is no separate address bar, search box and chat. The prompt understands them all.

| Go somewhere | Run a command | Bring in your tabs |
|---|---|---|
| ![Typing wikipedia.org in the prompt suggests the Wikipedia pages visited before](docs/images/prompt-url.png) | ![Typing / lists the commands with a short description each, tagged Script or AI](docs/images/prompt-command.png) | ![Typing @ in a question lists the open tabs with their pages as a tree](docs/images/prompt-mention.png) |
| Type an address and it opens in a new tab. Pages you know are suggested. | Type `/` to see what there is: bookmark, translate, summarise the links on a page and more. | Type `@` to jump to a tab or page, or to ask about it. |

**Ask about what you are reading.** Add the page to the prompt and ask: what matters here, how two articles differ, what to see in Sintra. Links in the answer take you to the pages.

**Let it do the clicking.** The assistant opens pages, sorts your tabs, searches your history and fills in forms. You see each step, and it clicks or types in a page only after you allow it.

![On the article about sleeping cars, asked to open the article of a famous train, the assistant wants to type "Orient Express" into Wikipedia's search, with Allow, Allow for this run and Deny buttons](docs/images/assistant.png)

**Teach it once.** Tell the assistant "open my trip pages with /trip" and that command is yours. It replays at once, the same way every time, without asking the model again.

![The skills page with the user's own commands /trip and /wiki and the steps they replay](docs/images/macros.png)

## Find what you once read

You remember the page, not where it was. Antimony finds it by the words it contained or what it was about, with a picture of each page. Add a note, and the page is a bookmark.

![The history search for "train": five Wikipedia articles with pictures and the matched words in bold, one of them with the note "Book the sleeper early"](docs/images/history.png)

## And it stays out of the way

- **Reading without the clutter.** See any article as plain text and pictures, in the font, background and width you like.
- **Any language.** Translate a page and keep its look, its links and the original.
- **A look for your eyes.** Describe what you need, such as "a light theme suitable for astigmatism", and pick from themes that meet the WCAG 2.2 AA contrast rules.
- **Quiet.** Mute everything with one click, or just the page that is too loud.
- **Passwords.** Logins are saved encrypted on your computer and filled in for you, and the assistant never gets them.

See [all features](docs/features.md).

## Your data stays yours

Browsing history and settings stay on your device. Web pages run in sandboxed views with no access to the browser's internals. The assistant gets a page's content (through your Claude Code CLI) only when you add the page to the prompt, name its tab with `@`, or run a command that needs it, such as `/translate`. For a request it can also search your history and see the titles, addresses, notes and summaries of matching pages; `/history-access off` stops that. To find pages by topic, the title and the start of the text of pages you visit are also sent to Claude, except pages with password or card fields; `/history-topics off` stops that. Antimony stores no API key. The browser installed on Windows asks GitHub every 4 hours whether there is a newer version.

<sub>The screenshots show articles from [Wikipedia](https://en.wikipedia.org/), whose text is available under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); the photos belong to their authors, named on Wikipedia. The assistant's answers are examples.</sub>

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
