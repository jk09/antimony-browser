import { describe, expect, it, vi } from 'vitest'
import type { StackInfo, StackPort } from '../../agent/main'
import type { HistoryReader } from '../../history/main'
import { parseNeeds } from '../shared/definition'
import type { PageText } from '../shared/page-text'

const held = vi.fn(async () => ({ held: false, shown: false }))
vi.mock('../../passwords/main', () => ({ filledPassword: held }))
const { DataDesk, MAX_VISITS, readShownPage } = await import('./data')

const NOW = 1_800_000_000_000
const visit = (id: number, url: string) => ({
  id,
  url,
  title: `T${id}`,
  site: 'a.example',
  at: NOW - id * 1000,
  dwellMs: 5,
  from: null,
})
const ask = (name: string, args: Record<string, unknown> = {}) => ({ id: 1, name, args })

function desk(needs: string, parts: { visits?: number; page?: PageText; tabs?: StackInfo[] } = {}) {
  const reader: HistoryReader = {
    visits: vi.fn((_from, _to, limit) =>
      Array.from({ length: Math.min(limit, parts.visits ?? 2) }, (_, n) =>
        visit(n, `https://a.example/${n}`),
      ),
    ),
    bookmarks: () => [{ url: 'https://b.example/', title: 'B', note: 'n', at: 1 }],
    isSensitive: (url) => url.includes('login'),
  }
  const tabs = { list: () => parts.tabs ?? [] } as unknown as StackPort
  return new DataDesk(
    parseNeeds(needs),
    { history: () => reader, tabs: () => tabs, page: parts.page ?? null },
    NOW,
  )
}

describe('the data a script gets', () => {
  it('is counted once however often it is read, and its addresses are remembered', () => {
    const own = desk('history:7')
    const visits = own.answer(ask('history.visits', { days: 7 })) as object[]
    own.answer(ask('history.visits', { days: 1 }))
    expect(visits[0]).not.toHaveProperty('id')
    expect(own.reads).toEqual({
      visits: { count: 2, first: NOW - 1000, last: NOW, cut: false },
    })
    expect(own.knows('https://a.example/1')).toBe(true)
    expect(own.knows('https://a.example/1?data=x')).toBe(false)
  })

  it('says when there are more visits than it gives', () => {
    const own = desk('history:all', { visits: MAX_VISITS + 5 })
    expect(own.answer(ask('history.visits'))).toHaveLength(MAX_VISITS)
    expect(own.reads.visits).toMatchObject({ count: MAX_VISITS, cut: true })
  })

  it('is refused unless declared, and then not counted', () => {
    const own = desk('')
    for (const name of ['history.visits', 'bookmarks.list', 'tabs.list', 'page.read']) {
      expect(() => own.answer(ask(name))).toThrow("didn't declare")
    }
    expect(own.reads).toEqual({})
    expect(own.answer(ask('passwords.list'))).toBeUndefined()
  })

  it('leaves out sensitive pages and results of scripts among the tabs', () => {
    const page = (url: string) => ({ url, title: '', depth: 0, ref: 'p', active: false })
    const tab = { rootTitle: '', current: false, imported: false }
    const own = desk('tabs, bookmarks', {
      tabs: [
        { ...tab, name: 'a', pages: [page('https://a.example/'), page('https://a.example/login')] },
        { ...tab, name: 'graph', script: true, pages: [] },
      ],
    })
    const tabs = own.answer(ask('tabs.list')) as { name: string; pages: { url: string }[] }[]
    expect(tabs).toHaveLength(1)
    expect(tabs[0]!.pages.map((p) => p.url)).toEqual(['https://a.example/'])
    own.answer(ask('bookmarks.list'))
    expect(own.reads).toEqual({ tabs: 1, bookmarks: 1 })
  })
})

describe('reading the shown page', () => {
  const text: PageText = {
    sensitive: false,
    url: 'https://a.example/',
    title: '',
    text: 'x',
    links: [],
  }
  const contents = (result: PageText) =>
    ({ executeJavaScriptInIsolatedWorld: async () => result }) as never

  it('is refused for pages with a password or card field', async () => {
    await expect(readShownPage(contents(text))).resolves.toEqual(text)
    await expect(readShownPage(contents({ ...text, sensitive: true }))).rejects.toThrow('password')
    held.mockResolvedValueOnce({ held: true, shown: false })
    await expect(readShownPage(contents(text))).rejects.toThrow('password')
    await expect(readShownPage(null)).rejects.toThrow('No web page')
  })
})
