// Every browser tool, declared once (see tool-spec.ts). The order is the order the model gets.
import type { ToolSpec } from './tool-spec'

export const pageKeys = [
  'Enter',
  'Tab',
  'Escape',
  'Backspace',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  'Space',
] as const
export type PageKey = (typeof pageKeys)[number]

const STACK = 'The stack name, with or without the @ (e.g. @news).'
const MACRO = 'Macro name without the slash: lowercase letters, digits and -, up to 32.'
const SELECTOR = 'CSS selector of the element, from read_page.'

export const toolSpecs: readonly ToolSpec[] = [
  {
    name: 'navigate',
    group: 'navigation',
    kind: 'navigation',
    replayable: true,
    summary: 'Load a web address in the current stack.',
    description:
      'Load a web address (http or https URL, or a host like example.com) in the page and wait for it to load.',
    params: [{ name: 'url', type: 'string', description: 'The address to load.', required: true }],
    returns: "The loaded page's address, title and loading state.",
    approval: 'to leave the site after the assistant read a page or your history',
    examples: [
      { input: { url: 'example.com' }, explanation: 'Opens example.com in the current stack.' },
      {
        input: { url: 'https://en.wikipedia.org/wiki/Lion' },
        explanation: 'Opens this exact page.',
      },
    ],
  },
  {
    name: 'go_back',
    group: 'navigation',
    kind: 'navigation',
    replayable: true,
    summary: 'Go back one page.',
    description: 'Go back one page in history.',
    params: [],
    returns: "The page's address, title and loading state.",
    examples: [{ input: {}, explanation: 'Like the Back button.' }],
  },
  {
    name: 'go_forward',
    group: 'navigation',
    kind: 'navigation',
    replayable: true,
    summary: 'Go forward one page.',
    description: 'Go forward one page in history.',
    params: [],
    returns: "The page's address, title and loading state.",
    examples: [{ input: {}, explanation: 'Like the Forward button.' }],
  },
  {
    name: 'reload',
    group: 'navigation',
    kind: 'navigation',
    replayable: true,
    summary: 'Reload the page.',
    description: 'Reload the page.',
    params: [],
    returns: "The page's address, title and loading state.",
    examples: [{ input: {}, explanation: 'Loads the current page again.' }],
  },
  {
    name: 'stop',
    group: 'navigation',
    kind: 'navigation',
    replayable: true,
    summary: 'Stop loading the page.',
    description: 'Stop loading the page.',
    params: [],
    returns: "The page's address, title and loading state.",
    examples: [{ input: {}, explanation: 'Stops a page that is still loading.' }],
  },
  {
    name: 'new_stack',
    group: 'stacks',
    kind: 'navigation',
    replayable: true,
    summary: 'Open a new stack, at the home page or at a web address.',
    description:
      'Open a new stack (the browser\'s tabs; like Ctrl/Cmd+N, "open a new window/tab") at the home page, or at url if given, and make it the current page.',
    params: [
      {
        name: 'url',
        type: 'string',
        description: 'The address to open; the home page if left out.',
      },
    ],
    returns: "The new page's address, title and loading state.",
    examples: [
      { input: {}, explanation: 'Opens a new stack at the home page.' },
      { input: { url: 'example.com' }, explanation: 'Opens example.com in a new stack.' },
    ],
  },
  {
    name: 'list_stacks',
    group: 'stacks',
    kind: 'history',
    replayable: false,
    summary: 'List the open stacks, or the pages of one stack.',
    description:
      "List the user's open stacks (the browser's tabs), in the user's order (move_stack changes it), with their root page and number of pages; with stack, list that stack's pages as an outline with their URLs. Use it to count stacks or find which stack holds a page.",
    params: [
      { name: 'stack', type: 'string', description: 'A stack name, with or without the @.' },
    ],
    returns: 'The stacks with their first page and number of pages, or the pages as an outline.',
    examples: [
      { input: {}, explanation: 'Lists all open stacks.' },
      { input: { stack: '@news' }, explanation: 'Lists the pages of the stack @news.' },
    ],
  },
  {
    name: 'switch_stack',
    group: 'stacks',
    kind: 'stack',
    replayable: true,
    summary: 'Make another open stack the current one.',
    description:
      'Make an open stack (a browser tab) the current one, by its name from list_stacks or <browser_state>; the page tools then act on its page.',
    params: [{ name: 'stack', type: 'string', description: STACK, required: true }],
    returns: "The name of the stack and its page's address and title.",
    examples: [{ input: { stack: '@news' }, explanation: 'Switches to @news.' }],
  },
  {
    name: 'close_stack',
    group: 'stacks',
    kind: 'stack',
    replayable: false,
    summary: 'Close a stack with all its pages.',
    description:
      'Close an open stack (a browser tab) with all its pages, by its name. Only when the user asked to close it; the user is asked to approve. Closing the current stack makes the most recently used one current.',
    params: [{ name: 'stack', type: 'string', description: STACK, required: true }],
    returns: 'How many stacks are still open.',
    approval: 'every time',
    examples: [{ input: { stack: '@news' }, explanation: 'Closes @news.' }],
  },
  {
    name: 'rename_stack',
    group: 'stacks',
    kind: 'stack',
    replayable: false,
    summary: 'Rename a stack.',
    description:
      'Rename an open stack. The new name becomes lowercase letters, digits and dashes ("My Work" → @my-work, at most 32 characters); if another stack has it, -2, -3… is added. The user then refers to the stack by the new @name.',
    params: [
      { name: 'stack', type: 'string', description: STACK, required: true },
      { name: 'name', type: 'string', description: 'The new name.', required: true },
    ],
    returns: 'The new name, which gets a number if another stack has it.',
    examples: [
      {
        input: { stack: '@news', name: 'Morning reading' },
        explanation: 'Renames @news to @morning-reading.',
      },
    ],
  },
  {
    name: 'move_stack',
    group: 'stacks',
    kind: 'stack',
    replayable: true,
    summary: 'Move a stack to another position in the list.',
    description:
      "Move an open stack to a position in the user's order of stacks (as list_stacks and the stack switcher show it): 1 is the top; a position past the end puts it last.",
    params: [
      { name: 'stack', type: 'string', description: STACK, required: true },
      { name: 'position', type: 'integer', description: '1 = top.', required: true },
    ],
    returns: 'The new position.',
    examples: [{ input: { stack: '@news', position: 1 }, explanation: 'Moves @news to the top.' }],
  },
  {
    name: 'close_page',
    group: 'stacks',
    kind: 'stack',
    replayable: false,
    summary: 'Close a page of a stack and the pages opened from it.',
    description:
      "Close one page of a stack together with the pages opened from it (its branch), like the page's × in the stack's tree, by its @stack/ref from list_stacks. Closing a stack's first page closes the whole stack; closing the page a stack shows loads its parent. Only when the user asked to close it; the user is asked to approve.",
    params: [
      {
        name: 'page',
        type: 'string',
        description: 'The page as @stack/ref, e.g. @docs/manual.',
        required: true,
      },
    ],
    returns: 'What was closed.',
    approval: 'every time',
    examples: [
      {
        input: { page: '@docs/manual' },
        explanation: 'Closes the page manual of the stack @docs and the pages below it.',
      },
    ],
  },
  {
    name: 'get_page_state',
    group: 'navigation',
    kind: 'navigation',
    replayable: false,
    summary: 'Show the address, title and loading state of the page.',
    description: 'Current URL, title, loading state and whether back / forward are possible.',
    params: [],
    returns: "The page's address, title, loading state and whether back and forward are possible.",
    examples: [{ input: {}, explanation: 'Checks whether the page has loaded.' }],
  },
  {
    name: 'search_history',
    group: 'history',
    kind: 'history',
    replayable: false,
    summary: 'Search the pages you visited before.',
    description:
      "Search the user's browsing history (pages they visited before, with their notes). mode 'meaning' (default) finds pages about a topic even without the exact words; 'text' matches exact words in the pages' titles, addresses and text. bookmarked: only pages the user noted. Returns up to 20 pages, best match first. Use it for anything the user read or visited earlier; open a result with navigate.",
    params: [
      {
        name: 'query',
        type: 'string',
        description: 'What to look for, in a few words.',
        required: true,
      },
      {
        name: 'mode',
        type: 'string',
        description: 'How to search (default meaning).',
        enum: ['meaning', 'text'],
      },
      {
        name: 'bookmarked',
        type: 'boolean',
        description: 'Only pages the user noted (default false).',
      },
    ],
    returns: 'Up to 20 pages with address, last visit and your note, best match first.',
    examples: [
      {
        input: { query: 'sourdough recipes' },
        explanation: 'Pages about this topic, even without these words.',
      },
      {
        input: { query: 'borrow checker', mode: 'text' },
        explanation: 'Pages that contain these words.',
      },
      { input: { query: 'travel', bookmarked: true }, explanation: 'Only pages you noted.' },
    ],
  },
  {
    name: 'recall_history',
    group: 'history',
    kind: 'history',
    replayable: false,
    summary: 'Recall visited pages by a request or a picture, shown as a cloud.',
    description:
      "Recall pages from the user's browsing history by a request and/or by an image the user attached to their current message (compared with screenshots of the pages, e.g. \"the page with a picture like this\"). Returns up to 20 pages with a relevance score (0–1) and keywords saying what each is about, and the overall keywords. Unless show is false it also opens the Recall page, where the user sees the result as a keyword cloud (view 'words') or a picture cloud (view 'images'). Use it to show the user what they read about a topic, or to find a page by a picture; use search_history for a quick list. Give query, image or both.",
    params: [
      { name: 'query', type: 'string', description: "What to recall, in the user's words." },
      {
        name: 'image',
        type: 'integer',
        description:
          "Use the n-th image attached to the user's current message (1 = first) as the picture to look for.",
      },
      {
        name: 'view',
        type: 'string',
        description: 'Show a keyword cloud (words) or a picture cloud (images).',
        enum: ['words', 'images'],
      },
      {
        name: 'show',
        type: 'boolean',
        description: 'Open the Recall page with the cloud (default true).',
      },
    ],
    returns: 'Up to 20 pages with a relevance score and keywords.',
    examples: [
      {
        input: { query: 'what I read about lions' },
        explanation: 'Opens the Recall page with a keyword cloud.',
      },
      {
        input: { image: 1, view: 'images' },
        explanation: 'Pages that look like the first image you attached.',
      },
      {
        input: { query: 'lions', show: false },
        explanation: 'Only answers, without opening the Recall page.',
      },
    ],
  },
  {
    name: 'save_macro',
    group: 'macros',
    kind: 'macro',
    replayable: false,
    summary: 'Store a macro that you run by typing /name.',
    description:
      "Store a macro the user can run later by typing /name in the prompt, without you. Its steps are browser tool calls replayed in order; only navigate, go_back, go_forward, reload, stop, new_stack, switch_stack, move_stack, click, type_text, press_key and scroll can be steps, with the same inputs as those tools. A string input may contain {{param}} placeholders, filled from the arguments typed after /name (in order; the last parameter takes the rest of the line; an @stack or @stack/page argument becomes that page's URL). Declare every placeholder in params with a short hint of what to type. Replaces a macro with the same name.",
    params: [
      { name: 'name', type: 'string', description: MACRO, required: true },
      {
        name: 'description',
        type: 'string',
        description: 'What the macro does, in a few words.',
        required: true,
      },
      {
        name: 'params',
        type: 'array',
        description: 'Parameters in the order they are typed after /name.',
        required: true,
        items: [
          {
            name: 'name',
            type: 'string',
            description: 'Placeholder name: letters, digits and _ (used as {{name}}).',
            required: true,
          },
          {
            name: 'hint',
            type: 'string',
            description: 'What to type, e.g. "search term".',
            required: true,
          },
        ],
      },
      {
        name: 'steps',
        type: 'array',
        description: 'The tool calls to replay, in order.',
        required: true,
        items: [
          { name: 'tool', type: 'string', description: 'A replayable tool name.', required: true },
          { name: 'input', type: 'object', description: "The tool's input.", required: true },
        ],
      },
    ],
    returns: 'The saved name and how to type it.',
    approval: 'after the assistant read a page or your history',
    examples: [
      {
        input: {
          name: 'wiki',
          description: 'Open a Wikipedia article',
          params: [{ name: 'term', hint: 'article title' }],
          steps: [{ tool: 'navigate', input: { url: 'https://en.wikipedia.org/wiki/{{term}}' } }],
        },
        explanation: 'Saves /wiki <term>.',
      },
    ],
  },
  {
    name: 'list_macros',
    group: 'macros',
    kind: 'macro',
    replayable: false,
    summary: 'List your macros with their parameters and steps.',
    description: 'List the saved macros with their parameters and steps.',
    params: [],
    returns: 'Every macro with its description, parameters and steps.',
    examples: [{ input: {}, explanation: 'Lists all macros.' }],
  },
  {
    name: 'delete_macro',
    group: 'macros',
    kind: 'macro',
    replayable: false,
    summary: 'Delete a macro.',
    description: 'Delete a saved macro.',
    params: [{ name: 'name', type: 'string', description: MACRO, required: true }],
    returns: 'The name of the deleted macro.',
    approval: 'after the assistant read a page or your history',
    examples: [{ input: { name: 'wiki' }, explanation: 'Deletes /wiki.' }],
  },
  {
    name: 'import_browsing_data',
    group: 'import',
    kind: 'import',
    replayable: true,
    summary: 'Import the browsing data exported from Edge.',
    description:
      'Import the file Edge\'s "Export browsing data" created (a .csv) into the user\'s history and stacks: pages are grouped into stacks by site and, when the assistant can tell, by topic. Only call it when the user asked to import a file in this request. Give the path they gave, or no path to open a file dialog where the user chooses. The user is asked to approve it.',
    params: [
      {
        name: 'path',
        type: 'string',
        description:
          'Path of the exported .csv file on this computer; omit to let the user choose it in a dialog.',
      },
    ],
    returns: 'One line saying what was imported.',
    approval: 'every time the assistant calls it',
    examples: [
      { input: {}, explanation: 'Lets you choose the file.' },
      { input: { path: '~/Downloads/history.csv' }, explanation: 'Imports this file.' },
    ],
  },
  {
    name: 'summarize_links',
    group: 'page',
    kind: 'read',
    replayable: false,
    skillOnly: true,
    summary: 'Summarise the pages that this page links to.',
    description:
      "Fetch the pages the current page's main text links to (without cookies) and summarise each with the selected model; for /link-summaries only.",
    params: [],
    returns: 'The linked pages with a summary each.',
    examples: [{ input: {}, explanation: 'What /link-summaries runs.' }],
  },
  {
    name: 'read_page',
    group: 'page',
    kind: 'read',
    replayable: false,
    summary: 'Read the text and the interactive elements of the page.',
    description:
      'Read the visible text of the page and a numbered list of its interactive elements (role, name, CSS selector). Use the selectors with click and type_text.',
    params: [],
    returns: "The page's visible text and a list of its links, buttons and fields.",
    examples: [{ input: {}, explanation: 'Reads the current page.' }],
  },
  {
    name: 'find_in_page',
    group: 'page',
    kind: 'read',
    replayable: false,
    summary: 'Find text on the page.',
    description:
      'Find text on the page (case-insensitive); returns the number of matches and snippets.',
    params: [{ name: 'text', type: 'string', description: 'The text to find.', required: true }],
    returns: 'The number of matches and the text around them.',
    examples: [
      {
        input: { text: 'opening hours' },
        explanation: 'Finds "opening hours", in upper or lower case.',
      },
    ],
  },
  {
    name: 'screenshot',
    group: 'page',
    kind: 'read',
    replayable: false,
    summary: 'Take a screenshot of the visible part of the page.',
    description: 'Take a screenshot of the visible part of the page.',
    params: [],
    returns: 'The picture, for the assistant.',
    examples: [{ input: {}, explanation: 'Lets the assistant see the page.' }],
  },
  {
    name: 'click',
    group: 'actions',
    kind: 'action',
    replayable: true,
    summary: 'Click an element of the page.',
    description: 'Click an element. The user must approve each click.',
    params: [{ name: 'selector', type: 'string', description: SELECTOR, required: true }],
    returns: "The page's address, title and loading state.",
    examples: [
      {
        input: { selector: '#search-button' },
        explanation: 'Clicks the element with the id search-button.',
      },
    ],
  },
  {
    name: 'type_text',
    group: 'actions',
    kind: 'action',
    replayable: true,
    summary: 'Type into a text field, replacing its content.',
    description:
      'Replace the content of a text field with `text`, optionally pressing Enter afterwards. The user must approve it. Password and payment card fields are refused.',
    params: [
      { name: 'selector', type: 'string', description: SELECTOR, required: true },
      { name: 'text', type: 'string', description: 'The text to type.', required: true },
      { name: 'submit', type: 'boolean', description: 'Press Enter afterwards (default false).' },
    ],
    returns: "The page's address, title and loading state.",
    examples: [
      {
        input: { selector: '#q', text: 'lions', submit: true },
        explanation: 'Types "lions" into the field and presses Enter.',
      },
    ],
  },
  {
    name: 'press_key',
    group: 'actions',
    kind: 'action',
    replayable: true,
    summary: 'Press a key in the page.',
    description: 'Press a key in the page (on the focused element). The user must approve it.',
    params: [
      {
        name: 'key',
        type: 'string',
        description: 'The key to press.',
        required: true,
        enum: pageKeys,
      },
    ],
    returns: "The page's address, title and loading state.",
    examples: [
      { input: { key: 'Escape' }, explanation: 'Presses Escape, for example to close a dialog.' },
    ],
  },
  {
    name: 'scroll',
    group: 'page',
    kind: 'read',
    replayable: true,
    summary: 'Scroll the page.',
    description: 'Scroll the page by about a screen, or to the top or bottom.',
    params: [
      {
        name: 'direction',
        type: 'string',
        description: 'Where to scroll.',
        required: true,
        enum: ['up', 'down', 'top', 'bottom'],
      },
    ],
    returns: 'The new scroll position.',
    examples: [{ input: { direction: 'down' }, explanation: 'Scrolls down by about a screen.' }],
  },
  {
    name: 'help',
    group: 'help',
    kind: 'help',
    replayable: false,
    summary: 'Show what the browser can do, or how to use one tool or command.',
    description:
      "Show the user the browser's help in the conversation: every tool, /command, skill and macro, or with name the arguments and examples of one. Call it when the user asks what you or the browser can do, or how a tool or command works; not to look something up for yourself. The user sees the text, so don't repeat it.",
    params: [
      {
        name: 'name',
        type: 'string',
        description:
          'A tool, command, skill or macro, e.g. search_history or /model; everything if left out.',
      },
    ],
    returns: 'The help text, which is also shown in the conversation.',
    examples: [
      { input: {}, explanation: 'Lists everything.' },
      {
        input: { name: 'search_history' },
        explanation: 'Shows the arguments and examples of search_history.',
      },
    ],
  },
]
