import { describe, expect, it } from 'vitest'
import { formatHelp, type HelpTopics } from './help'
import { toolSpecs } from './tool-specs'

const topics: HelpTopics = {
  commands: [
    { name: 'model', usage: '<model>', description: 'Choose the model', options: ['haiku'] },
    { name: 'history', usage: '<search>', description: 'Search the pages you visited' },
  ],
  skills: [
    { name: 'reload', description: 'Reload the page', params: [], builtin: true },
    {
      name: 'link-summaries',
      description: 'Summarise the linked pages',
      params: [],
      builtin: true,
    },
    {
      name: 'wiki',
      description: 'Open an article',
      params: [{ name: 'term', hint: 'article title' }],
      builtin: false,
    },
  ],
}
const on = { pageAccess: true, historyAccess: true }
const help = (name: string, access = on) => formatHelp(name, toolSpecs, topics, access)

describe('the overview', () => {
  it('shows a newcomer what to type, without any name that can’t be typed', () => {
    const { found, text } = help('')
    expect(found).toBe(true)
    for (const tool of toolSpecs) if (tool.name.includes('_')) expect(text).not.toContain(tool.name)
    expect(text).toContain('  wikipedia.org')
    expect(text).toContain('  /reload\n  /history bread')
    expect(text).toContain('\n  go back\n')
    expect(text).toContain('AI – the AI model writes the result, which can vary')
    expect(text).toMatch(/Your macros\n {2}\/wiki <term>\n {4}Open an article/)
    expect(text.split('\n').length).toBeLessThan(45)
    expect(help('', { ...on, pageAccess: false }).text).toContain('(turn on page access first)')
  })

  it('explains the words on the screen', () => {
    expect(help('skill').text).toMatch(/^Skill: something/)
    expect(help('Page access').text).toMatch(/^Page access: whether/)
    expect(help('tabs')).toEqual(help('stack'))
  })
})

describe('/help all', () => {
  it('lists every tool except skill-only ones, the commands, skills and macros', () => {
    const { found, text } = help('all')
    expect(found).toBe(true)
    for (const tool of toolSpecs) {
      if (tool.skillOnly) expect(text).not.toContain(tool.name)
      else expect(text).toContain(`\n  ${tool.name}`)
    }
    expect(text).toContain(
      '  search_history [query] [bookmarked]\n    Search the pages you visited before.\n    Ask: find the bread recipe I read last week',
    )
    expect(text).toContain('  /model <model> · Script\n    Choose the model')
    expect(text).toMatch(/Built-in skills \(type them too\)\n {2}\/reload/)
    expect(text).toMatch(/Your macros\n {2}\/wiki <term> · Script\n {4}Open an article/)
    expect(text).not.toContain('off, turn on')
  })

  it('marks what is off: whole groups on the heading, single tools on their line', () => {
    const { text } = help('all', { pageAccess: false, historyAccess: false })
    expect(text).toContain('\nPage – off, turn on with /page-access on\n')
    expect(text).toContain('\nPage actions – off, turn on with /page-access on\n')
    expect(text).toContain('\nHistory – off, turn on with /history-access on\n')
    expect(text).toMatch(/\nTabs\n/)
    expect(text).toMatch(/list_tabs \[tab\]\n.*\(off, turn on with \/history-access on\)/)
  })

  it('says when there are no macros', () => {
    const { text } = formatHelp('all', toolSpecs, { ...topics, skills: [] }, on)
    expect(text).toContain('Your macros\n  None saved yet.')
  })
})

describe('the details of a name', () => {
  it('shows arguments, returns, needs and examples of a tool', () => {
    expect(help('Search_History').text).toBe(
      [
        'search_history [query] [bookmarked]',
        'Search the pages you visited before.',
        'A tool of the assistant, not a command. Ask for it in your own words: find the bread recipe I read last week',
        '',
        'Arguments',
        '  query – string, optional',
        '    What to look for, in a few words; may be left out only with bookmarked.',
        '  bookmarked – boolean, optional',
        '    Only pages the user noted (default false).',
        '',
        'Returns: Up to 20 pages with address, last visit and your note, best match first.',
        '',
        'Needs: history access (on)',
        '',
        'Examples',
        '  {"query":"sourdough recipes"}',
        '    Pages with these words or about this topic.',
        '  {"query":"travel","bookmarked":true}',
        '    Only pages you noted.',
      ].join('\n'),
    )
  })

  it('shows access, approval and nested arguments', () => {
    expect(help('click', { ...on, pageAccess: false }).text).toContain(
      'Needs: page access (off, turn on with /page-access on); your approval',
    )
    expect(help('close_tab').text).toContain('Needs: your approval every time')
    expect(help('stop').text).toContain('Needs: nothing')
    expect(help('save_macro').text).toMatch(/Each has:\n {6}name – string, required/)
  })

  it('shows commands, skills and macros, with or without the slash', () => {
    expect(help('model').text).toBe(
      '/model <model>\nChoose the model\nScript: does the same thing every time.\n\nExamples\n  /model haiku',
    )
    expect(help('/history')).toEqual(help('history'))
    expect(help('wiki').text).toBe(
      '/wiki <term>\nYour macro\nOpen an article\nScript: does the same thing every time.\n\nArguments\n  term – required\n    article title',
    )
  })

  it('shows both for a name shared by a tool and a skill; with the slash only the skill', () => {
    expect(help('reload').text).toMatch(/^reload\n[\s\S]*\n\n\/reload\n/)
    expect(help('/reload').text).toMatch(/^\/reload\nBuilt-in skill/)
  })

  it('suggests close names for an unknown one', () => {
    expect(help('serch_history')).toEqual({
      found: false,
      text: 'Nothing here is named serch_history. Did you mean search_history? /help shows what you can type.',
    })
    expect(help('hist').text).toContain('/history')
    // Four suggestions at most, and what was typed.
    expect(help('_tab').text.match(/_tab/g)!.length).toBeLessThanOrEqual(5)
    expect(help('qqqqqq').text).toBe('Nothing here is named qqqqqq. /help shows what you can type.')
    expect(help('summarize_links').found).toBe(false)
  })
})
