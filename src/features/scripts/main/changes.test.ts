import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StackInfo, StackPort } from '../../agent/main'
import type { Change } from '../shared/changes'
import { planChanges, type ChangePorts } from './changes'

const page = (ref: string) => ({
  title: `T ${ref}`,
  url: `https://a.example/${ref}`,
  depth: 0,
  ref,
  active: false,
})
const tab = (name: string, ...refs: string[]): StackInfo => ({
  name,
  rootTitle: `Root ${name}`,
  current: false,
  imported: false,
  pages: refs.map(page),
})

let tabs: StackInfo[]
let log: string[]
let ports: ChangePorts
beforeEach(() => {
  tabs = [tab('news', '1', '2'), tab('mail', '3'), { ...tab('graph'), script: true }]
  log = []
  const port = {
    list: () => tabs,
    rename: (name: string, wanted: string) => {
      const found = tabs.find((candidate) => candidate.name === name)
      if (!found) return null
      found.name = wanted
      return { name: wanted, asked: wanted }
    },
    move: (name: string, position: number) => {
      log.push(`move ${name} ${position}`)
      return true
    },
    close: (name: string) => {
      const before = tabs.length
      tabs = tabs.filter((candidate) => candidate.name !== name)
      log.push(`close ${name}`)
      return tabs.length < before
    },
    closePage: (name: string, ref: string) => {
      const found = tabs.find((candidate) => candidate.name === name)!
      found.pages = found.pages.filter((candidate) => candidate.ref !== ref)
      log.push(`close ${name}/${ref}`)
      return true
    },
    folders: { group: vi.fn((names: string[], to: string) => log.push(`group ${names} ${to}`)) },
  }
  ports = {
    tabs: port as unknown as StackPort,
    bookmarks: { add: (url) => (url.includes('a.example') ? 'bookmarked' : null) },
    open: (url) => log.push(`open ${url}`),
    knows: (url) => url.includes('a.example'),
  }
})
const plan = (...changes: Change[]) => planChanges(changes, ports)

describe('a list of changes', () => {
  it('names everything in full and changes nothing before it is allowed', () => {
    const { lines, summary } = plan(
      { do: 'close', tab: 'mail' },
      { do: 'close', tab: 'news', page: '@news/2' },
      { do: 'open', url: 'https://b.example/?q=1' },
      { do: 'open', url: 'https://a.example/' },
    )
    expect(summary).toBe('close 1 tab, close 1 page and open 2 pages')
    expect(lines).toEqual([
      'Close the tab “mail” (T 3, https://a.example/3; 1 page)',
      'Close the page “T 2” in “news”: https://a.example/2',
      'Open https://b.example/?q=1 (an address the script made)',
      'Open https://a.example/',
    ])
    expect(log).toEqual([])
  })

  it('is refused for a tab or page that is not there, or the result of a script', () => {
    const mail: Change = { do: 'close', tab: 'mail' }
    expect(() => plan(mail, { do: 'close', tab: 'gone' })).toThrow('Change 2: No tab is named gone')
    expect(() => plan(mail, { do: 'close', tab: 'graph' })).toThrow('Change 2')
    expect(() => plan({ do: 'close', tab: 'mail', page: '1' })).toThrow('has no page 1')
  })

  it('runs in order, also on what the list itself changed', () => {
    const results = plan(
      { do: 'rename', tab: 'news', name: 'daily' },
      { do: 'group', tabs: ['news', 'mail'], folder: 'Work' },
      { do: 'close', tab: 'news', page: '1' },
      { do: 'close', tab: 'news', page: '2' },
      { do: 'close', tab: 'mail' },
    ).apply()
    expect(results).toEqual(Array(5).fill({ ok: true }))
    expect(log).toEqual(['group daily,mail Work', 'close daily/1', 'close daily/2', 'close mail'])
  })

  it('skips a tab that changed since and says so, and goes on', () => {
    const asked = plan(
      { do: 'close', tab: 'news' },
      { do: 'close', tab: 'mail' },
      { do: 'bookmark', url: 'https://b.example/', note: '' },
    )
    tabs[0]!.pages.push(page('9'))
    expect(asked.apply()).toEqual([
      { ok: false, error: 'It changed since the user was asked.' },
      { ok: true },
      { ok: false, error: 'Only pages in the history can be bookmarked.' },
    ])
    expect(log).toEqual(['close mail'])
  })
})
