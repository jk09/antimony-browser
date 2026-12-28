# 0031. Show the browser's own pages in a stack of their own

- Status: Proposed
- Date: 2026-12-28
- Features: stacks, history, skills, passwords, welcome, appearance, prompt, navigation, agent
- Spec: tidy-annex-v5k8rd

## Context
History, skills, passwords and the other pages of the browser were overlays: each covered the page area (history: the conversation) until it was closed, with its own rules for when to give way. A click on the tab of the page behind one changed nothing, so the overlay stayed and the tab's page wasn't shown. These pages need the chrome UI's bridge, which web content must never get.

## Options considered
1. **A System stack that only lists them** – main keeps which pages are open and which is shown; the chrome UI still draws them. The list, search, Ctrl+Tab and closing come from stacks; no tab, preload or new origin.
2. **Real tabs with an internal address (`antimony://history`)** – ordinary tabs in every way, but page views would need a preload and IPC, against the rule for web content, and every page a build of its own.
3. **Close the overlays on any click in the stacks panel** – small, but a page and its search are lost each time, and they still aren't found among the tabs.

## Decision
Option 1. Main holds the state, because it knows every way a web page gets asked for. The stack exists while a page is open, sits on top of the list and isn't stored, recorded or shown to the assistant.

## Consequences
- One rule replaces each page's own: choosing anything in another stack shows its web page, and the browser's page stays open.
- A new page of the browser needs an id in stacks and follows its state.
- The assistant's runs leave the System stack, since they act on a web page that must be visible.
- The pages have no address: they are searched by title and command, and are gone after a restart.
