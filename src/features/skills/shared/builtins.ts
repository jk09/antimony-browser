import type { Skill } from '../ipc'

const builtin = (name: string, tool: string, description: string): Skill => ({
  name,
  description,
  params: [],
  steps: [{ tool, input: {} }],
  builtin: true,
})

/** One-step skills shipped with the app; they replay like saved ones. */
export const builtinSkills: Skill[] = [
  {
    name: 'import-edge',
    description:
      'Import your browsing data from Edge (a .csv file it exported) and group it by topic',
    params: [
      {
        name: 'file',
        hint: 'path to the Edge export (.csv); empty opens a dialog',
        optional: true,
      },
    ],
    steps: [{ tool: 'import_browsing_data', input: { path: '{{file}}' } }],
    ai: true,
    builtin: true,
  },
  {
    name: 'bookmark',
    description: 'Bookmark this page, with a note if you like',
    params: [{ name: 'note', hint: 'a few words to find it by', optional: true }],
    steps: [{ tool: 'add_bookmark', input: { note: '{{note}}' } }],
    builtin: true,
  },
  {
    ...builtin(
      'link-summaries',
      'summarize_links',
      'Summarise the pages this page links to, without opening them',
    ),
    ai: true,
  },
  {
    name: 'translate',
    description: 'Open a translation of the page, with its look and links as they are',
    params: [
      {
        name: 'language',
        hint: 'e.g. German, or “original” to go back',
        optional: true,
      },
    ],
    steps: [{ tool: 'translate_page', input: { language: '{{language}}' } }],
    ai: true,
    builtin: true,
  },
  builtin('update', 'update_browser', 'Update Antimony to its newest version'),
]
