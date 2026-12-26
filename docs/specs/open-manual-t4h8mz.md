# Feature Specification: One declaration per browser tool, and `/help`

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | Every assistant tool is declared once with structured metadata (summary, description, arguments, returns, examples) that generates the model's tool definition, the argument validation and a `--help`-style listing, shown by `/help`, `/help <name>` and a `help` tool |
| **Spec ID** | open-manual-t4h8mz |
| **Status** | Active <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-10-02 19:55 +00:00 |
| **Last updated** | 2026-12-26 20:50 +00:00 |
| **Affected features** | agent, prompt, skills |
| **Target release** | 0.1.0 |
| **Related links** | [violet-harbinger-p7w3kd](./violet-harbinger-p7w3kd.md) (assistant), [spoken-macro-m4q7zt](./spoken-macro-m4q7zt.md) (macros), [linked-digest-r5m2kw](./linked-digest-r5m2kw.md) (skill-only tools), ADR 0004, ADR 0012, ADR 0013, ADR 0015 |

**Status definitions:**
- **Draft:** The spec is being written or reviewed. The scope may still change.
- **Active:** The spec is approved and being implemented.
- **Done:** The feature is shipped. Record any changes from the spec in section 14.

## 2. Summary

- **Problem statement:** The assistant has 27 tools, the prompt 19 commands, and there are built-in skills and macros, but nothing in the browser lists them together or says how to use one. The tools' texts exist only for the model, as a prose description and a hand-written JSON schema in which many arguments have no description.
- **Desired outcome:** Each tool is declared once as a `ToolSpec`. That declaration generates what the model gets, the argument validation and the help text. `/help` lists tools, commands and skills, and `/help <name>` shows arguments and examples, both without a model call. Asked in plain language, the assistant shows the same listing through a `help` tool.

## 3. Background and Context

- **Current behavior:** `agent/main/tools.ts` holds `toolDefinitions` (name, kind, `replayable`, `skillOnly`, description, `input_schema`). `toolsFor({ pageAccess, historyAccess })` picks what the model is offered, `validateInput` checks calls against the schema, and `describeCall` and `executeTool` switch on the name. Commands are in `promptCommands` (`prompt/ipc.ts`), skills and macros in the skills feature. `/skills` opens a page with commands, skills and macros, but no tools.
- **Motivation:** The user can ask the browser what it can do and get an exact answer, and a tool's help can't drift from what the tool accepts.
- **Revision note (2026-12-26):** The first draft (2026-10-02) assumed 13 tools and several model providers. Since then history and stacks got their tools (`search_history`, `recall_history`, `list_stacks`, `new_stack` and others, through the `provide*` ports), history access got its own setting (ADR 0012), and the Claude Code CLI became the only provider (ADR 0015). The draft's `history_search`, `stack_list` and `stack_open`, its per-feature tool registry and its API and Ollama paths are dropped.

## 4. Goals

- Goal 1: One `ToolSpec` drives a tool's model definition, validation and help, so its arguments are written once.
- Goal 2: `/help` and `/help <name>` answer "what can the browser do" like a CLI's `--help`, without a model call.
- Goal 3: The assistant answers the same question with the same text.
- Goal 4: Existing tools keep their names, kinds, arguments, approvals, results and the wording the model reads.

## 5. Non-Goals

- Non-goal 1: New browser capabilities, or renaming existing tools. `help` is the only new tool.
- Non-goal 2: Features registering tools themselves. Tools stay declared in agent and reach other features through the existing ports.
- Non-goal 3: Changing approvals, page access or history access.
- Non-goal 4: Showing full tool definitions in the debugger (follow-up).
- Non-goal 5: Replacing the `/skills` page, or help in other languages.

## 6. User Stories

- As a user, I want `/help` to list every tool, command and skill, so that I know what I can ask for.
- As a user, I want `/help search_history` to show its arguments and examples, like `--help` in a terminal.
- As a user, I want to ask "what can you do in this browser?" and get the same listing.
- As a developer, I want to declare a new tool once and have its schema, validation and help follow.

## 7. Functional Requirements

1. **ToolSpec.** `agent/shared/tool-spec.ts` (pure) defines `ToolSpec`: `name`, `group` (`navigation`, `stacks`, `history`, `page`, `actions`, `macros`, `import`, `help`), `kind`, `replayable`, `skillOnly?`, `summary` (one line, ≤ 80 characters, for the user), `description` (when and how to use it, for the model), `params`, `returns`, `examples` (1–3 of `{ input, explanation }`).
2. **Params.** An ordered list of `{ name, type, description, required?, enum? }`. `type` is `string`, `boolean`, `integer`, `array` or `object`; arrays and objects may carry nested params (`save_macro`'s `params` and `steps`). Every param has a description.
3. **Model definition.** `toModelTool(spec)` returns `{ name, description, input_schema }`: the description as declared, the schema from `params` with `additionalProperties: false`. The existing tools' descriptions stay word for word; the only change the model sees in them is a description on arguments that had none. Summary, returns and examples are left out of the definition, so requests don't grow by them; the `help` tool gives them on demand. The output is the same on every call.
4. **Validation.** `validateInput` reads the spec and accepts and rejects what it does today, with the same messages.
5. **Existing tools.** All 27 are converted, in today's order. `toolsFor`, `describeCall`, `executeTool`, macro steps (`checkStep`) and skill-only handling behave as before.
6. **`help` tool.** Group and kind `help`, not replayable, param `name` (optional string). It needs no page, page access, history access or approval, and doesn't count as reading content. It adds the help block to the conversation (requirement 8) and returns the same text to the model with a note that the user already sees it. The tool's description and one line in `SYSTEM_PROMPT` say to call it when the user asks what the browser or assistant can do or how a tool or command works.
7. **Help text.** `agent/shared/help.ts` (pure):
   - *Overview*: tools by group, one line each with usage and summary; then commands, built-in skills and macros with their usage and description; then `/help <name> shows arguments and examples.` A group that can't be used now says why and how to enable it (`Page – off, turn on with /page-access on`, the same for history access). Skill-only tools are left out, because their skill is listed.
   - *Detail of a tool*: usage, summary, arguments (name, type, required or optional, allowed values, description), returns, what it needs (page access, history access, your approval), examples.
   - *Detail of a command, skill or macro*: usage, description, and its options or parameters with hints. A tool's examples show its input; commands, skills and macros show how to type them.
   - Usage is `name <required> [optional]`.
8. **`/help` command.** `/help` and `/help <name>` add a `help` item with that text to the assistant's conversation. The model never receives it, and it works while a run is active. New conversation clears it.
9. **Names.** `/help <name>` ignores case and accepts `search_history`, `history` and `/history`. If a name is both a tool and a command or skill (`reload`, `stop`), both are shown; with a leading `/` only the command or skill. An unknown name says so and suggests up to four close names. The prompt suggests tool, command and skill names after `/help `.
10. **Reserved name.** `help` becomes a built-in command, so new macros can't use it. A macro the user already saved as `help` is kept as `help-macro`, and the other macros are unaffected. (Today a stored macro with a reserved name makes the whole `skills.json` fail to load.)

## 8. Non-Functional Requirements

- Performance: `/help` is one IPC call and no network. The model's tool list grows by one tool and the missing argument descriptions.
- Reliability: `/help` works without the Claude Code CLI installed or logged in.
- Security: two new channels, chrome UI → main. `agent:help` takes one argument, checked as a string of at most 100 characters, returns nothing and only adds text to the conversation. `agent:tool-names` takes no arguments and returns the listed tools' names. `help` reads static metadata, the two access settings and the skill list. No web content gets anything new, so no ADR is needed.
- Privacy: when the model calls `help`, it sees the names, parameters and descriptions of the user's macros, which every request already contains.
- Accessibility: the block is selectable text under a labelled region and follows the conversation's text size.
- Platforms: no differences.

## 9. UX / UI Notes

- User flow: `/help` → overview in the conversation. `/help click` → detail. "What can you do here?" → the same overview, shown by the assistant.
- Visual considerations: a monospaced block that wraps at the panel's width (300–720 px) without horizontal scrolling, with each summary on its own indented line rather than in columns. For example:

  ```
  search_history <query> [mode] [bookmarked]
  Search the user's browsing history.

  Arguments
    query       string, required
                What to look for, in a few words.
    mode        meaning | text, optional
    …
  Needs: history access (on)

  Examples
    {"query": "rust async", "mode": "text"}
      Pages that contain these exact words.
  ```
- Edge cases: page or history access off; no macros saved; unknown name; `/help` before any conversation (the panel shows the block alone); `/help` during a run or a pending approval.

## 10. Technical Notes

- Proposed approach:
  - `agent/shared/tool-specs.ts`: the 28 declarations. `agent/main/tools.ts` keeps validation, `describeCall` and `executeTool`, and builds its definitions with `toModelTool`.
  - `help` formats in main for both `/help` and the tool, so the two texts can't differ. The item is a new `ConversationItem` kind, `{ kind: 'help', text }`.
  - `provideHelpTopics` in `agent/main.ts`, called by skills with `promptCommands` and the current skill list (skills already imports both), so agent imports neither feature.
  - The conversation shown in the panel is separate from the CLI session, so the block never reaches the model.
- Process split: declarations and formatting in `shared/`, everything else in main; the UI sends the command and renders the item. Suggestions get the tool names from `agent:tool-names`, because a feature's UI may only use another feature's `ipc.ts`, which has no runtime imports.
- Dependencies: skills → agent `main.ts` (`provideHelpTopics`). No npm packages.
- Risks / unknowns: the model may call `help` for itself and show an unwanted block; its description limits it to questions from the user.
- Open questions: none.

## 11. Acceptance Criteria

- [x] Every tool the model gets comes from a `ToolSpec`, and every argument has a description – `tool-spec.test.ts`.
- [x] For the 27 existing tools, names, order, kinds, `replayable`, descriptions and schemas (argument descriptions aside) equal those before the change – `tool-spec.test.ts` against a recorded copy.
- [x] Every example in a spec passes `validateInput` – `tool-spec.test.ts`.
- [x] Existing tests in `tools.test.ts`, `agent.test.ts` and `mcp-server.test.ts` pass, changed only where they list the offered tools.
- [x] `/help` lists all tools except skill-only ones, all commands, built-in skills and macros, and marks groups whose access is off – `help.test.ts`.
- [x] `/help <name>` shows arguments and examples for a tool, and usage for a command, skill and macro; `reload` shows both; unknown names suggest close ones – `help.test.ts`.
- [x] `/help` makes no CLI call and later requests don't contain its text – `agent.test.ts`, `e2e/prompt.spec.ts`.
- [x] The `help` tool runs without a page, access or approval and shows the same text as `/help` – `agent.test.ts`.
- [x] `agent:help` refuses anything but a short string – `main.test.ts`.
- [x] A stored macro named `help` loads as `help-macro` and the others stay – `skills/main.test.ts`.
- [x] agent, prompt and skills READMEs and `docs/features.md` are updated.

## 12. Testing / Verification

- Manual test plan: `/help`, `/help click`, `/help /history`, `/help reload`, `/help serch_history`; turn page access off and repeat `/help`; ask "what can you do in this browser?".
- Automated test coverage: unit tests as listed in section 11; an e2e test of `/help` and `/help <name>` with the fake CLI, which must not be started.
- Regression considerations: tool list and `SYSTEM_PROMPT` stay stable across requests; macros still accept the same steps.

## 13. Rollout / Follow-up

- Rollout plan: ships unflagged.
- Follow-up work: full tool definitions in the debugger; `docs/tools.md` generated from the specs.

## 14. Changes during implementation

- `ToolSpec` has an optional `approval` text (when the user is asked), because the approval rules for closing, importing, macros and leaving a site depend on the run and live in `Agent.callTool`.
- The 27 definitions were compared once with those before the change: equal apart from the added argument descriptions. The committed test is a snapshot of what the model reads, so later wording changes show up in review instead of failing against an old copy.
- "Examples pass `validateInput`" is tested in `tools.test.ts`, because shared code may not import main code.
- An unknown name from the model is returned to it as an error with the close names, and isn't shown to the user.
- In the overview, access that is off is noted on the heading when it holds for the whole group, else on the tool (`list_stacks` needs history access, the other stack tools don't).
- A new help block is shown from its first line instead of its end, because it is longer than the panel.
- Loading keeps a macro under `<name>-macro` for any name that became reserved, not only `help`.
