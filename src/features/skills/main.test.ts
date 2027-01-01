import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../app/main/features'
import type { HelpTopics, MacroPort } from '../agent/main'

const userData = mkdtempSync(join(tmpdir(), 'antimony-skills-'))
const quitListeners: (() => void)[] = []
vi.mock('electron', () => ({
  app: {
    getPath: () => userData,
    on: (_: string, listener: () => void) => quitListeners.push(listener),
  },
}))
const replay = vi.fn(async (_window: unknown, _label: string, _steps: unknown) => ({ ok: true }))
let macros: MacroPort | null = null
let helpTopics: (() => HelpTopics) | null = null
const replayable = [
  'add_bookmark',
  'import_browsing_data',
  'navigate',
  'click',
  'go_back',
  'reload',
  'go_forward',
  'stop',
  'new_tab',
  'switch_tab',
  'move_tab',
]
let onArea: (area: unknown) => void = () => {}
vi.mock('../navigation/main', () => ({
  onPageArea: (listener: typeof onArea) => (onArea = listener),
}))
/** The window a skill is typed in. */
const window = { name: 'window' }
let savedScripts: { get(name: string): unknown; names(): string[] } | null = null
const scriptsChanged = vi.fn()
vi.mock('../scripts/main', async () => {
  const definition = await vi.importActual<typeof import('../scripts/shared/definition')>(
    '../scripts/shared/definition',
  )
  return {
    ...definition,
    parseScript: definition.parseDefinition,
    provideSavedScripts: (scripts: typeof savedScripts) => (savedScripts = scripts),
    savedScriptsChanged: scriptsChanged,
  }
})
vi.mock('../agent/main', () => ({
  replay: (window: unknown, label: string, steps: unknown) => replay(window, label, steps),
  provideMacros: (port: MacroPort) => {
    macros = port
  },
  provideHelpTopics: (topics: () => HelpTopics) => {
    helpTopics = topics
  },
  checkStep: (step: { tool: string; input: Record<string, unknown> }) => {
    if (!replayable.includes(step.tool)) throw new TypeError(`${step.tool} can't be a macro step`)
    if (step.tool === 'navigate' && typeof step.input['url'] !== 'string') {
      throw new TypeError('navigate: missing argument url')
    }
  },
}))

const { register } = await import('./main')
const { channels } = await import('./ipc')
type Skill = import('./ipc').Skill

function setup() {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const ipc = { handle: (channel: string, fn: never) => handlers.set(channel, fn), send: vi.fn() }
  const ctx = { ipc, everyWindow: ipc }
  register(ctx as unknown as MainContext)
  onArea({ window, ipc })
  return {
    ctx,
    macros: macros!,
    call: (channel: string, ...args: unknown[]) => handlers.get(channel)!(...args),
  }
}

const macro = {
  name: 'dash',
  description: 'Team dashboard',
  params: [{ name: 'team', hint: 'team name' }],
  steps: [{ tool: 'navigate', input: { url: 'https://dash.example/{{team}}' } }],
}

describe('skills main', () => {
  beforeEach(() => replay.mockClear())

  it('lists the built-in skills and offers no way to save from the UI', () => {
    const { call } = setup()
    const names = (call(channels.list) as { name: string }[]).map((skill) => skill.name)
    expect(names).toEqual(expect.arrayContaining(['bookmark', 'import-edge', 'link-summaries']))
    expect(Object.values(channels)).toEqual([
      'skills:list',
      'skills:delete',
      'skills:restore-previous',
      'skills:run',
      'skills:request-open',
      'skills:list-changed',
      'skills:open',
    ])
  })

  describe('scripts', () => {
    const graph = {
      name: 'graph',
      description: 'Pages by site',
      params: [{ name: 'days', hint: 'number of days' }],
      script: { title: 'Pages', code: 'draw(params.days)', needs: 'history:30' },
    }

    it('run in the sealed page with what was typed as plain strings, never as code', async () => {
      const { call, macros } = setup()
      macros.save(graph)
      const typed = '7"); evil(`${1}'
      await call(channels.run, 'graph', typed)
      expect(replay).toHaveBeenCalledWith(window, `/graph ${typed}`, [
        { tool: 'run_script', input: { ...graph.script, args: { days: expect.any(String) } } },
      ])
      const [[, , steps]] = replay.mock.calls as unknown as [
        [unknown, unknown, { input: { code: string; args: { days: string } } }[]],
      ]
      expect(steps[0]!.input.code).toBe('draw(params.days)')
      expect(steps[0]!.input.args.days).toContain('evil(')
    })

    it('keep the version before, say what they read more, and come back after a restart', () => {
      const first = setup()
      expect(first.macros.save(graph).added).toEqual([])
      const wider = {
        ...graph.script,
        code: 'more(params.days)',
        needs: 'history:all, tabs',
        changes: 'close',
      }
      expect(first.macros.save({ ...graph, script: wider }).added).toEqual([
        'read all of your history',
        'read your open tabs',
        'ask to close tabs and pages',
      ])
      quitListeners.forEach((listener) => listener())

      const { call } = setup()
      const shown = () =>
        (call(channels.list) as Skill[]).find((skill) => skill.name === 'graph') as Skill
      expect(shown()).toMatchObject({ script: wider, previous: true })
      call(channels.restorePrevious, 'graph')
      expect(shown()).toMatchObject({
        script: graph.script,
        reads: ['your history (up to 30 days)'],
        previous: true,
      })
      call(channels.restorePrevious, 'graph')
      expect(shown().script).toEqual(wider)
      expect(savedScripts!.get('graph')).toEqual(wider)
      expect(savedScripts!.names()).toContain('graph')
      expect(scriptsChanged).toHaveBeenCalled()
      expect(() => call(channels.restorePrevious, 'nope')).toThrow('No earlier version')
      call(channels.delete, 'graph')
      expect(savedScripts!.get('graph')).toBeNull()
      quitListeners.forEach((listener) => listener())
    })

    it('are refused with steps too, wrong needs or a parameter the code does not read', () => {
      const { macros } = setup()
      expect(() => macros.save({ ...graph, steps: macro.steps })).toThrow('not both')
      expect(() =>
        macros.save({ ...graph, script: { ...graph.script, needs: 'passwords' } }),
      ).toThrow('passwords is unknown')
      expect(() => macros.save({ ...graph, params: [{ name: 'size', hint: '' }] })).toThrow('size')
    })
  })

  it('relays /skills to the chrome UI and reserves the name', () => {
    const { ctx, call, macros } = setup()
    call(channels.requestOpen)
    expect(ctx.ipc.send).toHaveBeenCalledWith(channels.open, null)
    expect(() => macros.save({ ...macro, name: 'skills' })).toThrow('built-in command')
    expect(() => macros.save({ ...macro, name: 'history-map' })).toThrow('built-in command')
    // A former name of /history-tabs, which still runs it.
    expect(() => macros.save({ ...macro, name: 'history-stacks' })).toThrow('built-in command')
  })

  it('saves macros from the assistant with parameters and hints, persists them and tells the UI', () => {
    const first = setup()
    expect(first.macros.save(macro)).toMatchObject({
      name: 'dash',
      params: [{ name: 'team', hint: 'team name' }],
    })
    expect(first.ctx.ipc.send).toHaveBeenCalledWith(channels.listChanged, expect.any(Array))
    quitListeners.forEach((flush) => flush())
    const second = setup()
    expect(second.call(channels.list)).toContainEqual({ ...macro, builtin: false })
    expect(second.macros.list().map((m) => m.name)).toEqual(['dash'])
  })

  it('rejects invalid and reserved names, unusable steps and mismatched parameters', () => {
    const { macros: port } = setup()
    for (const bad of [
      { ...macro, name: 'Dash!' },
      { ...macro, name: 'welcome' },
      { ...macro, name: 'bookmark' },
      { ...macro, steps: [] },
      { ...macro, steps: [{ tool: 'read_page', input: {} }] },
      { ...macro, steps: [{ tool: 'navigate', input: {} }] },
      { ...macro, steps: [{ tool: 'navigate', input: { url: { nested: true } } }] },
      { ...macro, params: [] },
      { ...macro, params: [...macro.params, { name: 'extra', hint: '' }] },
      { ...macro, params: [macro.params[0], macro.params[0]] },
      { ...macro, params: [{ name: 'team', hint: 'x'.repeat(81) }] },
      null,
    ]) {
      expect(() => port.save(bad), JSON.stringify(bad)).toThrow(TypeError)
    }
  })

  it('loads macros stored without params, taking them from the steps', () => {
    writeFileSync(
      join(userData, 'skills.json'),
      JSON.stringify({
        skills: [{ name: 'old', description: '', steps: macro.steps }],
      }),
    )
    const { macros: port } = setup()
    expect(port.list()).toMatchObject([
      { name: 'old', description: '', params: [{ name: 'team', hint: '' }], steps: macro.steps },
    ])
    port.delete('old')
    quitListeners.forEach((flush) => flush())
  })

  it('loads macros saved when tabs were called stacks', async () => {
    const steps = [
      { tool: 'new_stack', input: { url: 'https://a.example/' } },
      { tool: 'switch_stack', input: { stack: '{{which}}' } },
      { tool: 'move_stack', input: { stack: '@news', position: 1 } },
    ]
    writeFileSync(
      join(userData, 'skills.json'),
      JSON.stringify({ skills: [{ name: 'old', description: '', steps }] }),
    )
    const { call } = setup()
    expect(await call(channels.run, 'old', '@docs')).toEqual({ ok: true })
    expect(replay).toHaveBeenCalledWith(window, expect.anything(), [
      { tool: 'new_tab', input: { url: 'https://a.example/' } },
      { tool: 'switch_tab', input: { tab: '@docs' } },
      { tool: 'move_tab', input: { tab: '@news', position: 1 } },
    ])
  })

  it('keeps a macro saved as /help, now a command, as /help-macro, and the others', () => {
    const stored = (name: string) => ({ ...macro, name })
    writeFileSync(
      join(userData, 'skills.json'),
      JSON.stringify({ skills: [stored('help'), stored('dash'), stored('help-macro')] }),
    )
    const { macros: port } = setup()
    expect(port.list().map((m) => m.name)).toEqual(['help-macro-2', 'dash', 'help-macro'])
    expect(() => port.save(stored('help'))).toThrow('built-in command')
    for (const { name } of port.list()) port.delete(name)
    quitListeners.forEach((flush) => flush())
  })

  it('gives the help the commands, built-in skills and current macros', () => {
    const { macros: port } = setup()
    port.save(macro)
    const { commands, skills } = helpTopics!()
    expect(commands.map((c) => c.name)).toContain('help')
    expect(skills.map((s) => s.name)).toEqual(expect.arrayContaining(['bookmark', 'dash']))
    port.delete('dash')
    expect(helpTopics!().skills.map((s) => s.name)).not.toContain('dash')
  })

  it('runs a macro with its arguments through the agent replay', async () => {
    const { call, macros: port } = setup()
    port.save(macro)
    expect(await call(channels.run, 'dash', ' alpha ')).toEqual({ ok: true })
    expect(replay).toHaveBeenCalledWith(window, '/dash alpha', [
      { tool: 'navigate', input: { url: 'https://dash.example/alpha' } },
    ])
    expect(await call(channels.run, 'dash', '')).toEqual({ ok: false, error: 'Missing <team>' })
    await expect(async () => call(channels.run, 'nope', '')).rejects.toThrow('Unknown skill')
  })

  it('runs /link-summaries as the one summarize_links step', async () => {
    const { call } = setup()
    await call(channels.run, 'link-summaries', '')
    expect(replay).toHaveBeenCalledWith(window, '/link-summaries', [
      { tool: 'summarize_links', input: {} },
    ])
  })

  it('runs /update as the one update_browser step', async () => {
    const { call } = setup()
    await call(channels.run, 'update', '')
    expect(replay).toHaveBeenCalledWith(window, '/update', [{ tool: 'update_browser', input: {} }])
  })

  it('runs /translate with a language of several words, or none', async () => {
    const { call } = setup()
    for (const language of ['Brazilian Portuguese', '']) {
      await call(channels.run, 'translate', language)
      expect(replay).toHaveBeenLastCalledWith(window, `/translate ${language}`.trim(), [
        { tool: 'translate_page', input: { language } },
      ])
    }
  })

  it('runs /import-edge with the typed path, spaces included', async () => {
    const { call } = setup()
    await call(channels.run, 'import-edge', ' ~/Downloads/Edge browsing data.csv ')
    expect(replay).toHaveBeenCalledWith(window, '/import-edge ~/Downloads/Edge browsing data.csv', [
      { tool: 'import_browsing_data', input: { path: '~/Downloads/Edge browsing data.csv' } },
    ])
  })

  it('runs /import-edge without a path, which lets the import open its file dialog', async () => {
    const { call } = setup()
    expect(await call(channels.run, 'import-edge', '')).toEqual({ ok: true })
    expect(replay).toHaveBeenCalledWith(window, '/import-edge', [
      { tool: 'import_browsing_data', input: { path: '' } },
    ])
    const skill = (call(channels.list) as { name: string; params: unknown[] }[]).find(
      (s) => s.name === 'import-edge',
    )
    expect(skill!.params).toEqual([expect.objectContaining({ name: 'file', optional: true })])
  })

  it("doesn't let macros declare optional parameters", () => {
    const { macros: port } = setup()
    port.save({ ...macro, params: [{ name: 'team', hint: 'team name', optional: true }] })
    expect(port.list().find((saved) => saved.name === 'dash')!.params).toEqual([
      { name: 'team', hint: 'team name' },
    ])
  })

  it('runs built-ins, deletes macros (UI or assistant) but not built-ins', async () => {
    const { call, macros: port } = setup()
    await call(channels.run, 'bookmark', 'try it')
    expect(replay).toHaveBeenCalledWith(window, '/bookmark try it', [
      { tool: 'add_bookmark', input: { note: 'try it' } },
    ])
    port.save(macro)
    call(channels.delete, 'dash')
    expect((call(channels.list) as { name: string }[]).some((s) => s.name === 'dash')).toBe(false)
    port.save({ ...macro, name: 'ns', params: [], steps: [{ tool: 'new_tab', input: {} }] })
    port.delete('ns')
    expect(port.list()).toEqual([])
    expect(() => call(channels.delete, 'bookmark')).toThrow(TypeError)
    expect(() => port.delete('nope')).toThrow(TypeError)
  })
})
