export const channels = {
  history: 'prompt:history',
  record: 'prompt:record',
  clearHistory: 'prompt:clear-history',
  // A command from the application menu (Ctrl/Cmd+Alt+I), not a state change.
  open: 'prompt:open',
  // Ctrl/Cmd+Alt+B: show the panel if hidden, hide it if shown (main → UI, no payload).
  toggle: 'prompt:toggle',
  focusPage: 'prompt:focus-page',
  // Ctrl/Cmd+I: open the field-of-view prompt over the page, or close it (main → UI, no payload).
  fieldOfView: 'prompt:field-of-view',
  // The field of view hides the page view and gets a snapshot of it; uncover shows it again.
  coverPage: 'prompt:cover-page',
  uncoverPage: 'prompt:uncover-page',
} as const

export type HistoryKind = 'url' | 'query' | 'command'

export interface HistoryEntry {
  kind: HistoryKind
  text: string
  /** Epoch milliseconds of the last use. */
  at: number
}

export const HISTORY_LIMIT = 500

/** A built-in /command. Skills share the namespace, so their names can't be used for macros. */
export interface CommandInfo {
  name: string
  /** Argument placeholders shown in suggestions, e.g. `<model>`. */
  usage: string
  description: string
  /** Values suggested for the first argument. */
  options?: string[]
  /** The model writes the result; everything else does the same thing every time. */
  ai?: boolean
}

export const promptCommands: CommandInfo[] = [
  {
    name: 'help',
    usage: '[name]',
    description: 'Show what you can type here, or explain a word or command',
  },
  { name: 'new', usage: '', description: 'Start a new conversation' },
  { name: 'debug', usage: '', description: 'Show or hide the assistant debugger' },
  {
    name: 'model',
    usage: '<model>',
    description: 'Choose the model strength (runs through your Claude Code CLI)',
    options: ['haiku', 'sonnet', 'opus'],
  },
  {
    name: 'settings',
    usage: '<setting> <value>',
    description: 'Show the settings, or change one: model, theme, page or history access',
  },
  {
    name: 'welcome',
    usage: '',
    description: 'Open the welcome page: set up the Claude Code CLI, learn the prompt and skills',
  },
  {
    name: 'page-access',
    usage: 'on|off',
    description: 'Let the assistant read and act on the page',
    options: ['on', 'off'],
  },
  {
    name: 'history-access',
    usage: 'on|off',
    description: 'Let the assistant search your browsing history',
    options: ['on', 'off'],
  },
  {
    name: 'home',
    usage: '<url>',
    description:
      'Set the page new tabs open at (Ctrl/Cmd+T); /home clear removes it, /home reset restores bing.com',
    options: ['clear', 'reset'],
  },
  {
    name: 'viewer',
    usage: '',
    description: 'Show the page simplified, with your font, colours and column width, or as it is',
  },
  { name: 'menu', usage: '<menu> <item>', description: 'Run an item from the application menu' },
  {
    name: 'skills',
    usage: '',
    description: 'Show every command, built-in skill and macro, and what each does',
  },
  {
    name: 'passwords',
    usage: '',
    description: 'Show, add, change and delete saved logins',
  },
  {
    name: 'feedback',
    usage: '<text>',
    description:
      'Send feedback to the developers (a public GitHub issue, with your app and OS versions)',
  },
  { name: 'forget', usage: '<macro>', description: 'Delete a macro' },
  {
    name: 'forget-history',
    usage: '',
    description: 'Forget what you typed in this prompt (not the pages you visited)',
  },
  { name: 'history', usage: '<search>', description: 'Find visited pages by a word in them' },
  {
    name: 'recall',
    usage: '<request>',
    description: 'Let the AI pick the visited pages that fit a request, shown as words or pictures',
    ai: true,
  },
  {
    name: 'history-map',
    usage: '',
    description: 'Show visited pages as a map of groups and relations',
  },
  {
    name: 'history-tabs',
    usage: '<search>',
    description: 'Show every tab, closed ones too, with pictures of its pages; restore them',
  },
  {
    name: 'note',
    usage: '<text>',
    description: 'Bookmark this page, with a few words on it; /note clear removes it',
    options: ['clear'],
  },
  {
    name: 'history-clear',
    usage: '[all]',
    description: 'Forget the pages you visited (keeps bookmarks unless all)',
    options: ['all'],
  },
  {
    name: 'history-summaries',
    usage: 'on|off',
    description: 'Turn automatic summaries of the pages you visit on or off',
    options: ['on', 'off'],
  },
  {
    name: 'history-topics',
    usage: 'on|off',
    description: 'Let the AI note what each page you visit is about, to find its tab later',
    options: ['on', 'off'],
  },
]

/** Former names of commands, which keep working when typed (and stay taken) → their name now. */
export const renamedCommands: Readonly<Record<string, string>> = {
  'history-stacks': 'history-tabs',
}

export interface PromptApi {
  /** Most recent first. */
  history(): Promise<HistoryEntry[]>
  record(entry: { kind: HistoryKind; text: string }): Promise<void>
  clearHistory(): Promise<void>
  /** Called when the user presses Ctrl/Cmd+Alt+I. Returns an unsubscribe function. */
  onOpen(listener: () => void): () => void
  /** Called when the user presses Ctrl/Cmd+Alt+B. Returns an unsubscribe function. */
  onToggle(listener: () => void): () => void
  /** Called when the user presses Ctrl/Cmd+I. Returns an unsubscribe function. */
  onFieldOfView(listener: () => void): () => void
  /** Gives keyboard focus to the page view, if there is one. */
  focusPage(): Promise<void>
  /** Hides the page view and returns a snapshot of it (a JPEG data URL), or null without a page. */
  coverPage(): Promise<string | null>
  /** Shows the page view again. */
  uncoverPage(): Promise<void>
}
