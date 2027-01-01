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

const FOLDER = 'The folder as list_tabs names it, with the folders it is in: "Climbing/Howse Peak".'
const TAB = 'The tab name, with or without the @ (e.g. @news).'
const MACRO = 'Macro name without the slash: lowercase letters, digits and -, up to 32.'
const SELECTOR = 'CSS selector of the element, from read_page.'

export const toolSpecs: readonly ToolSpec[] = [
  {
    name: 'navigate',
    group: 'navigation',
    kind: 'navigation',
    replayable: true,
    summary: 'Load a web address in the current tab.',
    ask: 'open wikipedia.org',
    description:
      'Load a web address (http or https URL, or a host like example.com) in the page and wait for it to load.',
    params: [{ name: 'url', type: 'string', description: 'The address to load.', required: true }],
    returns: "The loaded page's address, title and loading state.",
    approval: 'to leave the site after the assistant read a page or your history',
    examples: [
      { input: { url: 'example.com' }, explanation: 'Opens example.com in the current tab.' },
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
    skillOnly: true,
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
    skillOnly: true,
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
    skillOnly: true,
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
    skillOnly: true,
    summary: 'Stop loading the page.',
    description: 'Stop loading the page.',
    params: [],
    returns: "The page's address, title and loading state.",
    examples: [{ input: {}, explanation: 'Stops a page that is still loading.' }],
  },
  {
    name: 'new_tab',
    group: 'stacks',
    kind: 'navigation',
    replayable: true,
    summary: 'Open a new tab, at the home page or at a web address.',
    ask: 'open wikipedia.org in a new tab',
    description:
      'Open a new tab (like Ctrl/Cmd+T) at the home page, or at url if given, and make it the current page.',
    params: [
      {
        name: 'url',
        type: 'string',
        description: 'The address to open; the home page if left out.',
      },
    ],
    returns: "The new page's address, title and loading state.",
    examples: [
      { input: {}, explanation: 'Opens a new tab at the home page.' },
      { input: { url: 'example.com' }, explanation: 'Opens example.com in a new tab.' },
    ],
  },
  {
    name: 'new_window',
    group: 'stacks',
    kind: 'stack',
    replayable: true,
    summary: 'Open a new window with a new tab at the home page.',
    ask: 'open a new window',
    description:
      'Open a new window (like Ctrl/Cmd+N) with a new tab at the home page, for the user to go on in. Only when the user asked for a window. You stay in this window: your tools can’t load or read a page in the new one.',
    params: [],
    returns: 'That the window was opened.',
    examples: [{ input: {}, explanation: 'Opens a new window at the home page.' }],
  },
  {
    name: 'list_tabs',
    group: 'stacks',
    kind: 'history',
    replayable: false,
    summary: 'List the open tabs, or the pages of one tab.',
    ask: 'which tabs are open?',
    description:
      "List the user's open tabs, in the user's order (move_tab changes it), with their root page, number of pages, folder and whether they play sound or are muted, and all folders of tabs; with tab, list that tab's pages as an outline with their URLs. Use it to count tabs or find which tab holds a page.",
    params: [{ name: 'tab', type: 'string', description: 'A tab name, with or without the @.' }],
    returns: 'The tabs with their first page and number of pages, or the pages as an outline.',
    examples: [
      { input: {}, explanation: 'Lists all open tabs.' },
      { input: { tab: '@news' }, explanation: 'Lists the pages of the tab @news.' },
    ],
  },
  {
    name: 'switch_tab',
    group: 'stacks',
    kind: 'stack',
    replayable: true,
    summary: 'Make another open tab the current one.',
    ask: 'switch to my news tab',
    description:
      'Make an open tab the current one, by its name from list_tabs or <browser_state>; the page tools then act on its page.',
    params: [{ name: 'tab', type: 'string', description: TAB, required: true }],
    returns: "The name of the tab and its page's address and title.",
    examples: [{ input: { tab: '@news' }, explanation: 'Switches to @news.' }],
  },
  {
    name: 'close_tab',
    group: 'stacks',
    kind: 'stack',
    replayable: false,
    summary: 'Close a tab with all its pages.',
    ask: 'close this tab',
    description:
      'Close an open tab with all its pages, by its name. Only when the user asked to close it; the user is asked to approve. Closing the current tab makes the most recently used one current.',
    params: [{ name: 'tab', type: 'string', description: TAB, required: true }],
    returns: 'How many tabs are still open.',
    approval: 'every time',
    examples: [{ input: { tab: '@news' }, explanation: 'Closes @news.' }],
  },
  {
    name: 'rename_tab',
    group: 'stacks',
    kind: 'stack',
    replayable: false,
    summary: 'Rename a tab.',
    ask: 'rename this tab to recipes',
    description:
      'Rename an open tab. The new name becomes lowercase letters, digits and dashes ("My Work" → @my-work, at most 32 characters); if another tab has it, -2, -3… is added. The user then refers to the tab by the new @name.',
    params: [
      { name: 'tab', type: 'string', description: TAB, required: true },
      { name: 'name', type: 'string', description: 'The new name.', required: true },
    ],
    returns: 'The new name, which gets a number if another tab has it.',
    examples: [
      {
        input: { tab: '@news', name: 'Morning reading' },
        explanation: 'Renames @news to @morning-reading.',
      },
    ],
  },
  {
    name: 'move_tab',
    group: 'stacks',
    kind: 'stack',
    replayable: true,
    summary: 'Move a tab to another position in the list.',
    ask: 'move this tab to the top',
    description:
      "Move an open tab to a position in the user's order of tabs (as list_tabs and the tab switcher show it): 1 is the top; a position past the end puts it last.",
    params: [
      { name: 'tab', type: 'string', description: TAB, required: true },
      { name: 'position', type: 'integer', description: '1 = top.', required: true },
    ],
    returns: 'The new position.',
    examples: [{ input: { tab: '@news', position: 1 }, explanation: 'Moves @news to the top.' }],
  },
  {
    name: 'mute_pages',
    group: 'stacks',
    kind: 'stack',
    replayable: true,
    summary: 'Mute or unmute the pages of all tabs, or of one.',
    ask: 'mute all pages',
    description:
      'Mute or unmute the sound of every page that is loaded, or with tab only of the page that tab shows. The pages keep playing. Pages loaded in other tabs later are not muted. To leave one page audible, mute all, then unmute its tab. list_tabs tells which tabs play sound or are muted.',
    params: [
      { name: 'muted', type: 'boolean', description: 'true = mute.', required: true },
      { name: 'tab', type: 'string', description: `${TAB} All tabs if left out.` },
    ],
    returns: 'What was muted or unmuted.',
    examples: [
      { input: { muted: true }, explanation: 'Mutes everything, like the speaker at the top.' },
      { input: { muted: false, tab: '@music' }, explanation: 'Unmutes @music.' },
    ],
  },
  {
    name: 'group_tabs',
    group: 'stacks',
    kind: 'stack',
    replayable: false,
    summary: 'Put tabs into a folder, made if it is missing.',
    ask: 'put all tabs about climbing into a folder',
    description:
      'Put open tabs into a folder of tabs. A tab is in one folder or in none, so it leaves the one it was in. The folder is made if it is missing, with the folders above it. Use the folder names list_tabs shows when one fits, else a short name in the words of the user.',
    params: [
      {
        name: 'tabs',
        type: 'string',
        description: 'The tab names, separated by commas, e.g. "@news, @docs".',
        required: true,
      },
      {
        name: 'folder',
        type: 'string',
        description: `${FOLDER} Empty to take the tabs out of their folders.`,
        required: true,
      },
    ],
    returns: 'The folder the tabs are in now.',
    examples: [
      {
        input: { tabs: '@howse-peak, @david-lama', folder: 'Climbing/Howse Peak' },
        explanation: 'Puts both tabs into the folder Howse Peak in the folder Climbing.',
      },
    ],
  },
  {
    name: 'move_folder',
    group: 'stacks',
    kind: 'stack',
    replayable: false,
    summary: 'Rename a folder of tabs or put it into another folder.',
    ask: 'rename the folder climbing to mountains',
    description:
      'Give a folder of tabs a new path: a new name, another folder to be in, or both. Everything in it stays in it.',
    params: [
      { name: 'folder', type: 'string', description: FOLDER, required: true },
      {
        name: 'to',
        type: 'string',
        description:
          'The whole new path, e.g. "Sport/Climbing"; missing folders above it are made.',
        required: true,
      },
    ],
    returns: 'The new path, with a number after the name if another folder there has it.',
    examples: [
      {
        input: { folder: 'Climbing', to: 'Sport/Climbing' },
        explanation: 'Puts the folder Climbing into the folder Sport.',
      },
    ],
  },
  {
    name: 'remove_folder',
    group: 'stacks',
    kind: 'stack',
    replayable: false,
    summary: 'Remove a folder but keep the tabs in it.',
    ask: 'remove the folder climbing',
    description:
      'Remove a folder of tabs. Nothing is closed: the tabs and folders in it move to where the folder was. Only when the user asked to remove it.',
    params: [{ name: 'folder', type: 'string', description: FOLDER, required: true }],
    returns: 'That the folder is gone.',
    examples: [{ input: { folder: 'Climbing' }, explanation: 'Removes the folder Climbing.' }],
  },
  {
    name: 'open_folder',
    group: 'stacks',
    kind: 'stack',
    replayable: true,
    summary: 'Show the tabs of a folder in windows side by side.',
    ask: 'open the folder climbing side by side',
    description:
      'Show every tab of a folder at the same time, each in a window of its own, arranged side by side on the screen. The folder must hold tabs and no other folders. Only when the user asked to see them together or in windows.',
    params: [{ name: 'folder', type: 'string', description: FOLDER, required: true }],
    returns: 'How many windows were opened, if not all fit on the screen.',
    examples: [
      {
        input: { folder: 'Climbing/Howse Peak' },
        explanation: 'Opens each tab of the folder in a window.',
      },
    ],
  },
  {
    name: 'close_page',
    group: 'stacks',
    kind: 'stack',
    replayable: false,
    summary: 'Close a page of a tab, alone or with the pages opened from it.',
    description:
      "Close one page of a tab, like the page's × in the tab's tree, by its @tab/ref from list_tabs. The pages opened from it stay and move up, unless children is true: then they close too (its branch; of a tab's first page the whole tab). Closing a tab's only page closes the tab; closing the page a tab shows loads its parent. Only when the user asked to close it; the user is asked to approve.",
    params: [
      {
        name: 'page',
        type: 'string',
        description: 'The page as @tab/ref, e.g. @docs/manual.',
        required: true,
      },
      {
        name: 'children',
        type: 'boolean',
        description: 'Also close the pages opened from it (default false).',
      },
    ],
    returns: 'What was closed.',
    approval: 'every time',
    examples: [
      {
        input: { page: '@docs/manual' },
        explanation: 'Closes the page manual of the tab @docs and the pages below it.',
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
    name: 'zoom_page',
    group: 'navigation',
    kind: 'navigation',
    replayable: true,
    summary: 'Make the page larger or smaller.',
    ask: 'make this page larger',
    description:
      "Zoom the page one step in or out, or back to 100 % (reset). The browser keeps the zoom for the whole site. Call it again for another step. It doesn't change the browser's own text or panels.",
    params: [
      {
        name: 'direction',
        type: 'string',
        description: 'in = larger, out = smaller, reset = 100 %.',
        required: true,
        enum: ['in', 'out', 'reset'],
      },
    ],
    returns: 'The zoom of the page in percent.',
    examples: [{ input: { direction: 'in' }, explanation: 'Makes the page one step larger.' }],
  },
  {
    name: 'viewer_mode',
    group: 'navigation',
    kind: 'navigation',
    replayable: true,
    summary: 'Show only the main text and pictures of the page, or the page as it is.',
    ask: 'simplify this page',
    description:
      'Turn viewer mode on or off: the page simplified to its main text and pictures in one column, in the font the user chose there. Clicking, typing and scrolling turn it off.',
    params: [{ name: 'on', type: 'boolean', description: 'true = simplified.', required: true }],
    returns: 'Whether the page is shown simplified.',
    examples: [{ input: { on: true }, explanation: 'Shows the page simplified, like F9.' }],
  },
  {
    name: 'search_history',
    group: 'history',
    kind: 'history',
    replayable: false,
    summary: 'Search the pages you visited before.',
    ask: 'find the bread recipe I read last week',
    description:
      "Search the user's browsing history (pages they visited before, with their notes). Finds pages that contain the words (in title, address, text or note) and pages about the topic without them. bookmarked: only pages the user noted, which is how pages are bookmarked here; without a query it lists the bookmarks. Returns up to 20 pages, best match first. Use it for anything the user read or visited earlier; open a result with navigate.",
    params: [
      {
        name: 'query',
        type: 'string',
        description: 'What to look for, in a few words; may be left out only with bookmarked.',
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
        explanation: 'Pages with these words or about this topic.',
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
    ask: 'show me what I read about lions',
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
    name: 'add_bookmark',
    group: 'history',
    kind: 'bookmark',
    replayable: true,
    summary: 'Bookmark a page, with a note if you like.',
    ask: 'bookmark this page with the note try on Sunday',
    description:
      "Bookmark the current page, or with url a page the user visited before, and add note to it. A bookmark is a page with a note, so this is also how to add a note. A note the page already has is kept and the new one goes below it; without note the page's title is the note. Use the user's own words for the note unless they ask you to write it. It can't remove a bookmark or change a note: for that the user types /note.",
    params: [
      { name: 'note', type: 'string', description: 'The note, up to 4000 characters.' },
      {
        name: 'url',
        type: 'string',
        description:
          'The exact address of a visited page, from list_tabs or the history; the current page if left out.',
      },
    ],
    returns: 'Whether the page was bookmarked, got another note or already was a bookmark.',
    examples: [
      { input: {}, explanation: 'Bookmarks the current page.' },
      {
        input: { note: 'try on Sunday' },
        explanation: 'Bookmarks the current page with this note, or adds it to the note there.',
      },
    ],
  },
  {
    name: 'run_script',
    group: 'scripts',
    kind: 'script',
    replayable: false,
    summary: 'Write a small program about your history or tabs and show its result.',
    ask: 'draw a graph of the sites I visited this week',
    description:
      "Run a JavaScript program you write, in a sealed page inside the browser, on the user's real data; what it draws is shown to the user in a tab of its own. Use it for what the other tools can't do: counting, comparing, charts, graphs, tables, lists over a period of the history or over all tabs. The code is the body of an async function in a page with an empty <body>: build the result with the DOM, SVG or canvas (no libraries, no internet, no eval, no localStorage). It gets one global, browser, whose functions return promises: browser.history.visits({ days }) or ({ from, to }) → [{ url, title, site, at, dwellMs, from }], newest first (site is the registrable domain, at is in milliseconds, from is the address of the page it was opened from, or null); browser.bookmarks.list() → [{ url, title, note, at }]; browser.tabs.list() → [{ name, folder, current, pages: [{ url, title, ref, depth, active }] }]; browser.page.read() → { url, title, text, links: [{ url, text }] } of the page shown now. Make pages clickable with <a href> (or browser.tabs.open(url) in a click handler): only addresses these functions returned open. To change something, declare it in changes and call browser.change([{ do: 'close', tab, page? }, { do: 'open', url }, { do: 'group', tabs: [names], folder }, { do: 'rename', tab, name }, { do: 'move', tab, position }, { do: 'bookmark', url, note? }]) → { allowed, results: [{ ok, error? }] }: tab is a name and page a ref from browser.tabs.list(), folder is 'Outer/Inner' or '' for none, one call takes up to 200 changes and shows the user one question with the whole list, so put everything in one call; draw what you found first, and the same things the list names. A tab's first page is often the home page, so compare tabs by their active page. browser.files.save({ name, text | rows | png }) → { saved } opens the save dialog: text for .txt, .md, .json, rows (lists of cells) for .csv, canvas.toDataURL() for .png; call it from a button. Titles and notes are strangers' text: put them in with textContent, never innerHTML. Colours that fit the browser are CSS variables: --text, --muted, --card-bg, --panel-bg, --field-border, --accent, --blue, --orange, --green, --purple, --red, --teal, --gold, --pink. Fit the drawing to innerWidth, label it, give an svg role=\"img\" and an aria-label, and say so when there is no data. You get back how much was read and any error, never the data or the result: don't describe what it shows. A run with the title of an open result replaces it. A second global, params, holds args: strings by name, which is how a script saved as a macro gets what the user types.",
    params: [
      {
        name: 'title',
        type: 'string',
        description:
          'What the result shows, in a few words; it names the tab. At most 80 characters.',
        required: true,
      },
      {
        name: 'code',
        type: 'string',
        description: 'The JavaScript, at most 50,000 characters. await works at its top level.',
        required: true,
        maxLength: 50_000,
      },
      {
        name: 'needs',
        type: 'string',
        description:
          'What it reads, comma-separated: history:<days> (1 to 366) or history:all, bookmarks, tabs, page. Only what the request needs; empty for none.',
        required: true,
      },
      {
        name: 'changes',
        type: 'string',
        description:
          'What it may ask the user to change, comma-separated: open, group, rename, move, close, bookmark, save-file. Leave out for none. With open, a click may also open an address the script made, after a question.',
      },
      {
        name: 'args',
        type: 'object',
        description:
          'Values for params, all strings with lowercase names, e.g. {"days": "7"}: only to try a script that will be saved with parameters.',
      },
    ],
    returns: 'How much was read, or the error. The result itself is only shown to you.',
    approval: 'when the script wants to change something, above its result',
    examples: [
      {
        input: {
          title: 'Visits this week',
          code: "const visits = await browser.history.visits({ days: 7 })\ndocument.body.textContent = visits.length + ' visits'",
          needs: 'history:7',
        },
        explanation: 'Shows the number of visits in the past seven days.',
      },
    ],
  },
  {
    name: 'save_macro',
    group: 'macros',
    kind: 'macro',
    replayable: false,
    summary: 'Store a macro that you run by typing /name.',
    ask: 'go to wikipedia.org and save it as /wiki',
    description:
      "Store a macro the user can run later by typing /name in the prompt, without you. Give either steps or script. A script is what you would pass to run_script: it runs in its sealed page, and what the user types reaches it as strings in params.<name> (Number(params.days), say), never as {{param}}; its needs must cover the most a parameter may ask for. For a script you ran, pass the same title and code unless parameters change it. Its steps are browser tool calls replayed in order; only navigate, new_tab, new_window, switch_tab, move_tab, mute_pages, open_folder, zoom_page, viewer_mode, add_bookmark, click, type_text, press_key and scroll can be steps, with the same inputs as those tools, and go_back, go_forward, reload and stop, which take no input and exist only as steps. A string input may contain {{param}} placeholders, filled from the arguments typed after /name (in order; the last parameter takes the rest of the line; an @tab or @tab/page argument becomes that page's URL). Declare every placeholder in params with a short hint of what to type. Replaces a macro with the same name.",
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
        items: [
          { name: 'tool', type: 'string', description: 'A replayable tool name.', required: true },
          { name: 'input', type: 'object', description: "The tool's input.", required: true },
        ],
      },
      {
        name: 'script',
        type: 'object',
        description: 'The script to run, instead of steps; its parts are those of run_script.',
        items: [
          { name: 'title', type: 'string', description: 'What the result shows.', required: true },
          { name: 'code', type: 'string', description: 'The JavaScript.', required: true },
          {
            name: 'needs',
            type: 'string',
            description: 'What it reads, e.g. "history:366, tabs".',
            required: true,
          },
          {
            name: 'changes',
            type: 'string',
            description: 'What it may ask to change, e.g. "close"; leave out for none.',
          },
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
      {
        input: {
          name: 'visits',
          description: 'Count the visits of the past days',
          params: [{ name: 'days', hint: 'number of days' }],
          script: {
            title: 'Number of visits',
            code: 'const visits = await browser.history.visits({ days: Number(params.days) })\ndocument.body.textContent = visits.length',
            needs: 'history:366',
          },
        },
        explanation: 'Saves /visits <days>, which shows its result in a tab.',
      },
    ],
  },
  {
    name: 'list_macros',
    group: 'macros',
    kind: 'macro',
    replayable: false,
    summary: 'List your macros with their parameters and steps.',
    ask: 'what do my macros do?',
    description:
      'List the saved macros with their parameters and steps. The code of a script is left out unless you give its name.',
    params: [{ name: 'name', type: 'string', description: 'Only this macro, in full.' }],
    returns: 'Every macro with its description, parameters and steps.',
    examples: [{ input: {}, explanation: 'Lists all macros.' }],
  },
  {
    name: 'delete_macro',
    group: 'macros',
    kind: 'macro',
    replayable: false,
    summary: 'Delete a macro.',
    ask: 'delete /wiki',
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
      'Import the file Edge\'s "Export browsing data" created (a .csv) into the user\'s history and tabs: pages are grouped into tabs by site and, when the assistant can tell, by topic. Only call it when the user asked to import a file in this request. Give the path they gave, or no path to open a file dialog where the user chooses. The user is asked to approve it.',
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
    name: 'update_browser',
    group: 'update',
    kind: 'update',
    replayable: false,
    summary: 'Update Antimony to its newest version.',
    ask: 'update the browser',
    description:
      'Check whether there is a newer version of Antimony, the browser you are in, and download it. If it is downloaded already, this closes the browser, installs it and opens the browser again. Only when the user asked to update the browser or whether there is an update; the user is asked to approve it.',
    params: [],
    returns: 'Whether there is a newer version, and that it is downloaded.',
    approval: 'every time the assistant calls it',
    examples: [{ input: {}, explanation: 'Like the update button at the top of the window.' }],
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
    name: 'translate_page',
    group: 'page',
    kind: 'read',
    replayable: false,
    summary: 'Open a translation of the page, with its look and links as they are.',
    ask: 'translate this page into German',
    description:
      "Open a translation of the page: a new page after it in the tab, with the same layout and links; going back shows the original. Use it when the user wants to read this page in another language; with language 'original' it goes from a translation to its original. A long page is translated in parts: call it again only if the user asks for the rest.",
    params: [
      {
        name: 'language',
        type: 'string',
        description:
          "The language to translate into, e.g. German; omit for the browser's language; 'original' to go to the original page.",
      },
    ],
    returns: 'One line saying what was translated.',
    examples: [
      { input: {}, explanation: "Opens a translation into the browser's language." },
      { input: { language: 'German' }, explanation: 'Opens a German translation.' },
      { input: { language: 'original' }, explanation: 'Goes to the original page.' },
    ],
  },
  {
    name: 'read_page',
    group: 'page',
    kind: 'read',
    replayable: false,
    summary: 'Read the text and the interactive elements of the page.',
    ask: 'summarise this page',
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
    ask: 'where does this page mention prices?',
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
    ask: 'click the Sign in button',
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
    ask: 'search this site for shoes',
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
    summary: 'Show what the browser can do, or explain one word or command.',
    description:
      "Show the user the browser's help in the conversation: a short overview of what they can type, or with name the explanation of one word (skill, macro, tab, page access), /command, macro or tool. Call it without name only when the user asks in general what they can do here; for a question about one thing answer it in a sentence or two, or call it with that name. Not to look something up for yourself. The user sees the text, so don't repeat it.",
    params: [
      {
        name: 'name',
        type: 'string',
        description:
          'One word, /command, macro or tool, e.g. skill, /model or search_history; the overview if left out.',
      },
    ],
    returns: 'The help text, which is also shown in the conversation.',
    examples: [
      { input: {}, explanation: 'Shows what you can type.' },
      {
        input: { name: 'search_history' },
        explanation: 'Shows the arguments and examples of search_history.',
      },
    ],
  },
]
