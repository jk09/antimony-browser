import { describe, expect, it } from 'vitest'
import { toModelTool, type ToolParam } from './tool-spec'
import { toolSpecs } from './tool-specs'

const allParams = (params: readonly ToolParam[]): ToolParam[] =>
  params.flatMap((param) => [param, ...allParams(param.items ?? [])])

describe('toolSpecs', () => {
  it('have unique names, short summaries, described arguments and 1–3 examples', () => {
    expect(new Set(toolSpecs.map((tool) => tool.name)).size).toBe(toolSpecs.length)
    for (const tool of toolSpecs) {
      expect(tool.summary.length, tool.name).toBeLessThanOrEqual(80)
      expect(tool.returns, tool.name).not.toBe('')
      expect(tool.examples.length, tool.name).toBeGreaterThanOrEqual(1)
      expect(tool.examples.length, tool.name).toBeLessThanOrEqual(3)
      for (const param of allParams(tool.params)) {
        expect(param.description, `${tool.name}: ${param.name}`).not.toBe('')
      }
    }
  })

  // What the model reads. A change here changes how it uses the tools: review it as such.
  it('give the model these definitions', () => {
    expect(toolSpecs.map(toModelTool)).toMatchSnapshot()
  })
})

describe('toModelTool', () => {
  it('builds the schema from the arguments, nested ones too, and leaves the help texts out', () => {
    expect(
      toModelTool({
        name: 'demo',
        group: 'page',
        kind: 'read',
        replayable: false,
        summary: 'For the user.',
        description: 'For the model.',
        params: [
          { name: 'mode', type: 'string', description: 'How.', required: true, enum: ['a', 'b'] },
          {
            name: 'list',
            type: 'array',
            description: 'What.',
            items: [{ name: 'n', type: 'integer', description: 'Count.', required: true }],
          },
        ],
        returns: 'Something.',
        examples: [{ input: { mode: 'a' }, explanation: 'Shows a.' }],
      }),
    ).toEqual({
      name: 'demo',
      description: 'For the model.',
      input_schema: {
        type: 'object',
        properties: {
          mode: { type: 'string', description: 'How.', enum: ['a', 'b'] },
          list: {
            type: 'array',
            description: 'What.',
            items: {
              type: 'object',
              properties: { n: { type: 'integer', description: 'Count.' } },
              required: ['n'],
              additionalProperties: false,
            },
          },
        },
        required: ['mode'],
        additionalProperties: false,
      },
    })
  })
})
