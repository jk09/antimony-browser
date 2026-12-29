# 0036. Give every window an assistant of its own

- Status: Accepted
- Date: 2026-12-29
- Features: agent, prompt, stacks, navigation, skills, menu, link-summaries, passwords, history
- Spec: paired-beacon-w8n3qk

## Context
ADR 0033 gave a stack a light window without the assistant. With several windows side by side that isn't enough: the prompt's shortcuts opened the panel of another window than the one in use, and nothing could be asked about the page in front. The owner asked for a prompt in every window.

## Options considered
1. **An assistant per window** – its own panel, conversation and run, on the page its window shows.
2. **One conversation shown in every window** – less state, but answers about one page appear beside another, and only one window can work at a time.
3. **One assistant that follows the focus** – the panel jumps between windows, and a run would lose its page when the user clicks elsewhere.

## Decision
Option 1; it supersedes ADR 0033 where that keeps the assistant, the prompt and passwords in the browser window.

- Navigation's `onPageArea` tells the features of every window; each area has its own `PageControls`. What is about a window's page (runs, approvals, skills, menu items, the field of view, notes) is registered per area; settings and the lists the prompt suggests are on `ctx.everyWindow`.
- `agent` keeps one `Agent` per window. The conversation goes with its window, and closing the window stops its run.
- "Current stack" means the one the window shows. Its assistant (`switch_stack`, `new_stack`) and its prompt (`@name`) can show another stack there, so a window isn't tied to one stack.
- The browser window keeps the overview, new stacks (Ctrl/Cmd+N) and the browser's own pages; `/history` and the like typed elsewhere open there and bring it to the front.
- The address bar of ADR 0033's window goes: the panel shows the address, as in the browser window.

## Consequences
- Several assistants can run at once, each a Claude Code CLI process.
- Every chrome UI window may now do most of what the browser window's may. All of them load the same bundled document with the same lock-down; web content still gets nothing.
- An assistant can take a stack out of another window, which closes a stack's own window and stops the run there.
- A link that opens a new tab still opens in the browser window, also when an assistant clicked it in another one.
- Conversations aren't kept when a window closes.
