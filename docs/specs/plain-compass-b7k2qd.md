# Feature Specification: A prompt a newcomer can use without instructions

## 1. Metadata

| Field | Value |
| --- | --- |
| **Feature name** | The prompt explains itself: examples, plain help, fixed or AI results marked, one language; checked by an agent that plays a first-time user |
| **Spec ID** | plain-compass-b7k2qd |
| **Status** | Done <!-- one of: Draft, Active, Done --> |
| **Author** | Claude Code |
| **Owner** | jk09 |
| **Reviewers** | jk09 |
| **Created on** | 2026-12-27 18:10 +00:00 |
| **Last updated** | 2026-12-28 18:55 +00:00 |
| **Affected features** | agent, appearance, history, link-summaries, prompt, skills, welcome |
| **Target release** | 0.1.0 |
| **Related links** | [open-manual-t4h8mz](./open-manual-t4h8mz.md) (help), ADR 0013, ADR 0029 |

## 2. Summary

- **Problem statement:** Someone who opens Antimony for the first time can't tell what the prompt takes. `/help` lists internal tool names such as `go_back` that can't be typed, a question about `chrome://` pages ends in an error, nothing says which results the model writes, and an English question can get a Slovak answer.
- **Desired outcome:** A person with no knowledge of the browser gets what they expect from the prompt with little effort, and an independent agent can check that again after every change.

## 3. Background and Context

- **Current behavior:** The placeholder is "Ask, type a URL, or / for skills". `/help` shows every tool, command and skill. The model picks the language of its answers.
- **Motivation:** The owner's request, with a screenshot of the help. The first run of the new agent on the unchanged prompt failed for the same reasons.

## 4. Goals

- Goal 1: Nothing on the screen names something the user can't type or click.
- Goal 2: The user knows before running a command whether the result is always the same.
- Goal 3: An address inside a question is part of the question.
- Goal 4: The prompt, its help and the answers are in one language.
- Goal 5: The check is repeatable, and the one who checks doesn't know the code.

## 5. Non-Goals

- Non-goal 1: Translating the UI. English is the only language it exists in.
- Non-goal 2: New abilities of the assistant, such as adding bookmarks or asking for page access inside a run.

## 7. Functional Requirements

1. **Agent.** `.claude/agents/first-time-user.md` plays a person who only sees the window. `e2e/usability/session.mjs` gives it that window: keys, clicks and a picture after each. `--offline` replaces the web with made-up pages and the model with whoever answers its requests, so it also runs in a cloud session.
2. **Examples.** The empty prompt shows one example each of an address, a request and a command, in small type.
3. **Help.** `/help` says in under 45 lines what can be typed and explains skill, macro, stack and page access. `/help all` is the full reference, commands first; tools say that they can't be typed and what to ask instead. `/help <word>` explains a word.
4. **Going back.** `/back` and `/forward` are built-in skills. An unknown command is quoted back with close names (`/go_back` → `/back`), and a mistyped one gets suggestions while typing.
5. **Script or AI.** Each command, nested option and past question in the suggestions has a tag, Script or AI, with a legend beneath. The skills page and the help use the same tags.
6. **Command list.** A bare `/` lists every command, the user's macros first, then the common ones. Descriptions are never cut off.
7. **Addresses.** The system prompt treats an address in a sentence as the subject of the question. Another browser's internal address typed alone gets its equivalent here without the model; the `navigate` tool gives the same sentence.
8. **One language.** `languageFor(app.getLocale())` gives the browser's language if the UI is translated into it, else English. The system prompt, link summaries and theme names use it.
9. **Results stay in view.** Recall, the history map and the skills page close when another page is shown. A new request closes the history view that covers the conversation, and the conversation keeps following when the prompt below it grows.
10. **Smaller fixes from the runs.** Switching page access returns to the input. "Assistant is thinking…" and no frame around the page until a tool runs. An empty note bookmarks the page. "Show my bookmarks" lists them all without the model. A one-step skill's error has no "Step 1". Recall says that its words can be clicked, and why it may find nothing. A command's search or request leaves the cursor in the prompt, and "Did you mean" can be clicked.

## 8. Non-Functional Requirements

- Security: no new tool, channel or permission. `search_history` without a query only lists bookmarks and stays behind history access.
- Accessibility: tags are text, not colour alone.

## 11. Acceptance Criteria

- [x] The overview contains no tool name that can't be typed – `help.test.ts`
- [x] `/go_back` answers with `/back` – `Prompt.test.tsx`
- [x] "how to open an equivalent of chrome:// special pages" reaches the assistant without an error, and `chrome://settings` alone is explained without it – `classify.test.ts`, `Prompt.test.tsx`
- [x] The empty prompt shows examples in a smaller font than typed text
- [x] Commands, options and past questions are tagged Script or AI – `suggest.test.ts`, `Prompt.test.tsx`
- [x] The language is English on a Slovak system – `language.test.ts`
- [x] The first-time user finishes every task without a blocker

## 12. Testing / Verification

- Manual test plan: run the `first-time-user` agent.
- Automated test coverage: unit tests as above, `e2e/prompt.spec.ts`.

## 13. Rollout / Follow-up

- Follow-up work: a tool to bookmark a page when asked (today the assistant suggests the command and a click puts it in the prompt), and asking for page access inside a run instead of sending the user to the button. Both change what the model may do and need the owner's decision.

## 14. Changes during implementation

- The simulated user ran after every round of fixes. Rounds 1–5 found blockers: tool names in help, a lost empty bookmark, answers hidden behind History, "show my bookmarks" finding none, Recall left over an opened page. Rounds 6 and 7 had no blocker and no failed task; round 6 led to clickable command lines in answers and to views making way for a new request.
- The agent's own verdict stays FAIL on its stricter limit of two frictions (seven in round 7). What it names is left to the owner: `/settings` as text instead of switches, bookmarking and page access without the detour, an answer in the question's language (against the one-language decision, ADR 0029), Recall's cloud for a single page, stack names that keep the first site.
- `/recall` finds a page by its topic only when it has a note or a summary; sending more pages to the model is a privacy decision and is left as it was.
- The rounds ran with an agent standing in for the model, on made-up websites; a real model was not tested.
- The tag was first called Fixed; the owner renamed it to Script on 2026-12-28.
- Written alongside the work from the owner's request; review happens on the pull request.
