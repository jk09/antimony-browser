import { describe, expect, it } from 'vitest'
import { promptCommands } from '../../prompt/ipc'
import { formatHelp } from '../shared/help'
import { toModelTool } from '../shared/tool-spec'
import { toolSpecs } from '../shared/tool-specs'
import { systemPrompt } from './agent'

// A tab is a collection of pages. "Stack" is only its name in the code: once the model reads it,
// it mixes the two words in its answers.
describe('the words for what is open', () => {
  const topics = { commands: promptCommands, skills: [] }
  const access = { pageAccess: true, historyAccess: true }
  const help = (name: string) => formatHelp(name, toolSpecs, topics, access).text

  it.each([
    ['the instructions', systemPrompt('English')],
    ['the tools', JSON.stringify(toolSpecs.map(toModelTool))],
    ['the commands', JSON.stringify(promptCommands)],
    ['the help', ['', 'all', ...toolSpecs.map((tool) => tool.name)].map(help).join('\n')],
  ])('%s say tab, never stack', (_what, text) => {
    expect(text).toMatch(/\btabs?\b/)
    expect(text).not.toMatch(/stack/i)
  })
})
