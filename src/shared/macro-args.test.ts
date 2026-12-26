import { describe, expect, it } from 'vitest'
import { argumentHint, paramLabel, parseArgs } from './macro-args'

describe('macro arguments', () => {
  it('splits arguments with quotes', () => {
    expect(parseArgs(`a "b c" 'd e' f`)).toEqual(['a', 'b c', 'd e', 'f'])
    expect(parseArgs('   ')).toEqual([])
  })

  it('hints the parameters still to type', () => {
    const params = [
      { name: 'team', hint: 'team name' },
      { name: 'query', hint: '' },
    ]
    expect(argumentHint(params, '')).toBe(' <team: team name> <query>')
    expect(argumentHint(params, ' ')).toBe('<team: team name> <query>')
    expect(argumentHint(params, ' alpha')).toBe(' <query>')
    expect(argumentHint(params, ' alpha ')).toBe('<query>')
    expect(argumentHint(params, ' alpha open bugs')).toBe('')
    expect(argumentHint(params, ' "two words" ')).toBe('<query>')
    expect(argumentHint([], '')).toBe('')
    // Still typing the command name.
    expect(argumentHint(params, 'x')).toBe('')
  })

  it('hints an optional parameter in brackets, until it is started', () => {
    const params = [{ name: 'file', hint: 'path to the file', optional: true }]
    expect(argumentHint(params, '')).toBe(' [file: path to the file]')
    expect(argumentHint(params, ' x')).toBe('')
    expect(paramLabel({ name: 'q', hint: '' })).toBe('<q>')
  })
})
