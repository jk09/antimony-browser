import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { MenuItemConstructorOptions } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../app/main/features'
import type { BookmarkPort, HistoryPort } from '../agent/main'
import type { PageEvent } from '../navigation/main'
import type { MapResult, SearchResult } from './ipc'
import type { PageMeta } from './shared/page-meta'

let userData = ''
const quitHandlers: (() => void)[] = []
vi.mock('electron', () => ({
  app: {
    getPath: () => userData,
    on: (event: string, handler: () => void) => {
      if (event === 'will-quit') quitHandlers.push(handler)
    },
  },
  powerMonitor: { getSystemIdleTime: () => 0, on: vi.fn() },
  nativeImage: {
    createFromBuffer: (buffer: Buffer) => ({
      isEmpty: () => buffer.length === 0,
      getSize: () => ({ width: 800, height: 500 }),
      toJPEG: () => Buffer.from(`full-${buffer.toString('hex')}`),
      resize: ({ width }: { width: number }) => ({
        toJPEG: () => Buffer.from(`small-${width}-${buffer.toString('hex')}`),
      }),
    }),
  },
}))

const complete = vi.fn()
let historySearch: HistoryPort | null = null
let bookmarks: BookmarkPort | null = null
let pageText: ((url: string) => string | null) | null = null
vi.mock('../../app/main/language', () => ({ browserLanguage: () => 'Slovak' }))
vi.mock('../agent/main', () => ({
  complete: (...args: unknown[]) => complete(...args),
  provideBookmarks: (port: BookmarkPort) => {
    bookmarks = port
  },
  providePageText: (read: (url: string) => string | null) => {
    pageText = read
  },
  provideHistorySearch: (port: HistoryPort) => {
    historySearch = port
  },
}))

let pageListener: ((event: PageEvent) => void) | null = null
let pageMeta: PageMeta
/** The tab the user looks at. */
let attendedTab = 1
let ctxWindow: unknown
let pageUrl = 'https://a.example/'
const pageContents = {
  getURL: () => pageUrl,
  executeJavaScriptInIsolatedWorld: vi.fn(async () => pageMeta),
  capturePage: vi.fn(async () => ({
    isEmpty: () => false,
    getSize: () => ({ width: 1600, height: 1000 }),
    resize: () => ({ toJPEG: () => Buffer.from([0xff, 0xd8, 0x01]) }),
    toJPEG: () => Buffer.from([0xff, 0xd8, 0x02]),
  })),
}
const filledPassword = vi.fn(async (_contents: unknown) => ({ held: false, shown: false }))
vi.mock('../passwords/main', () => ({
  filledPassword: (contents: unknown) => filledPassword(contents),
}))
let onArea: (area: unknown) => void = () => {}
let focusedArea: unknown = null
vi.mock('../navigation/main', () => ({
  onPageArea: (listener: typeof onArea) => (onArea = listener),
  focusedPageArea: () => focusedArea,
  getTabs: () => ({
    attended: () => ({ tabId: attendedTab, contents: pageContents, window: ctxWindow }),
  }),
  onPageEvent: (listener: (event: PageEvent) => void) => {
    pageListener = listener
    return () => {}
  },
}))

const {
  register,
  onPageDeleted,
  onPageMoved,
  pagePicture,
  pageTopics,
  parseOpen,
  parseRecallRequest,
  parseSearch,
} = await import('./main')
const { channels, HIGH_DWELL_MS } = await import('./ipc')

const meta = (overrides: Partial<PageMeta> = {}): PageMeta => ({
  title: 'Write-ahead logging',
  description: 'How WAL works',
  siteName: null,
  ogType: null,
  imageUrl: null,
  keywords: null,
  author: null,
  publishedAt: null,
  lang: 'en',
  contentType: 'text/html',
  contentLanguage: null,
  lastModified: null,
  canonicalLink: null,
  text: 'Readers do not block writers.',
  sensitive: false,
  ...overrides,
})

function setup() {
  userData = mkdtempSync(join(tmpdir(), 'antimony-history-'))
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const ipc = { handle: (channel: string, fn: never) => handlers.set(channel, fn), send: vi.fn() }
  const ctx = {
    window: {
      on: vi.fn(),
      isDestroyed: () => false,
      isVisible: () => true,
      isMinimized: () => false,
      isFocused: () => true,
      webContents: { focus: vi.fn() },
    },
    ipc,
    everyWindow: ipc,
    fileMenu: [] as MenuItemConstructorOptions[],
  }
  attendedTab = 1
  ctxWindow = ctx.window
  register(ctx as unknown as MainContext)
  focusedArea = ctx
  onArea(ctx)
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(...args)
  /** An event of the active tab (1); navigations add a session history entry. */
  type Raw<T> = T extends unknown ? Omit<T, 'tabId' | 'entry'> & { tabId?: number } : never
  const page = (event: Raw<PageEvent>) =>
    pageListener!({
      tabId: 1,
      ...(event.type.startsWith('navigated') && { entry: 'new' }),
      ...event,
    } as PageEvent)
  return { ctx, call, page }
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 9, 1, 12) })
  pageMeta = meta()
  pageUrl = 'https://a.example/'
  complete.mockReset()
  pageContents.capturePage.mockClear()
  pageContents.executeJavaScriptInIsolatedWorld.mockClear()
})
afterEach(() => {
  for (const handler of quitHandlers.splice(0)) handler()
  vi.useRealTimers()
})

describe('history main', () => {
  it('records the page of the window the user looks at', async () => {
    const { call, page } = setup()
    const search = async () =>
      (
        (await call(channels.search, {
          query: '',
          related: false,
          bookmarked: false,
        })) as SearchResult
      ).pages
    const visit = (tabId: number, url: string) =>
      page({ tabId, type: 'navigated', url, status: 200, transition: 'link' } as never)
    visit(1, 'https://a.example/')
    // Another window moves on by itself, then the user turns to it.
    visit(2, 'https://b.example/')
    expect((await search()).map(({ url }) => url)).toEqual(['https://a.example/'])
    attendedTab = 2
    page({ tabId: 2, type: 'attended', url: 'https://b.example/', title: 'B', loading: false })
    page({ type: 'title', title: 'Not B' })
    const pages = await search()
    expect(pages.map(({ url }) => url).sort()).toEqual(['https://a.example/', 'https://b.example/'])
    expect(pages.find(({ url }) => url === 'https://b.example/')!.title).toBe('B')
  })

  it('reads nothing from a translated page', async () => {
    const { page } = setup()
    pageUrl = 'https://a.example/#translated=Slovak'
    page({ type: 'navigated', url: pageUrl, status: 200, transition: 'typed' })
    page({ type: 'loaded', url: pageUrl })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(pageContents.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled()
    expect(pageContents.capturePage).not.toHaveBeenCalled()
  })

  it('rejects malformed arguments', () => {
    const { call } = setup()
    const bad: [string, ...unknown[]][] = [
      [channels.suggest, 42],
      [channels.suggest, 'x'.repeat(501)],
      [channels.search, { query: 'a', related: 'yes', bookmarked: false }],
      [channels.search, { query: 1, related: false, bookmarked: false }],
      [channels.search, 'a'],
      [channels.screenshot, '1'],
      [channels.screenshot, 1.5],
      [channels.screenshot, -1],
      [channels.setNote, 1, 42],
      [channels.setNote, 1, 'x'.repeat(4001)],
      [channels.delete, null],
      [channels.clear, 'all'],
      [channels.updateSettings, { summaries: 'yes' }],
      [channels.updateSettings, { topics: 1 }],
      [channels.updateSettings, { other: true }],
      [channels.requestOpen, { query: 1 }],
      [channels.requestOpen, { path: '/etc' }],
      [channels.recall, { query: '', sketch: null }],
      [channels.recall, { query: 'x'.repeat(501), sketch: null }],
      [channels.recall, { query: 'a', sketch: 'data:image/png;base64,AAAA' }],
      [channels.recall, { query: 'a', sketch: 'data:image/jpeg;base64,<script>' }],
      [channels.recall, { query: 'a', sketch: `data:image/jpeg;base64,${'A'.repeat(1_000_000)}` }],
      [channels.recall, { query: 'a', sketch: null, view: 'words' }],
      [channels.recall, 'lions'],
      [channels.requestRecall, 42],
      [channels.map, { range: 'year', text: '' }],
      [channels.map, { range: '7d', text: 'x'.repeat(201) }],
      [channels.map, { range: '7d', text: '', extra: 1 }],
      [channels.map, '7d'],
    ]
    for (const [channel, ...args] of bad) {
      expect(() => call(channel, ...args), `${channel} ${JSON.stringify(args)}`).toThrow(TypeError)
    }
    expect(parseSearch({ query: '', related: true, bookmarked: true })).toEqual({
      query: '',
      related: true,
      bookmarked: true,
    })
    expect(parseOpen(undefined)).toEqual({})
    expect(
      parseRecallRequest({ query: ' lions ', sketch: 'data:image/jpeg;base64,/9j/AA==' }),
    ).toEqual({ query: 'lions', sketch: 'data:image/jpeg;base64,/9j/AA==' })
  })

  it('records visits from page events and serves suggestions, search and the current page', async () => {
    const { call, page } = setup()
    page({
      type: 'navigated',
      url: 'https://www.example.com/wal?utm_source=x',
      status: 200,
      transition: 'typed',
    })
    page({ type: 'title', title: 'WAL' })
    page({ type: 'loaded', url: 'https://www.example.com/wal' })
    await vi.advanceTimersByTimeAsync(1500)

    expect(call(channels.suggest, 'exam')).toEqual([
      { url: 'https://www.example.com/wal', title: 'Write-ahead logging' },
    ])
    const found = (await call(channels.search, {
      query: 'readers',
      related: false,
      bookmarked: false,
    })) as { pages: { url: string; snippet?: string }[] }
    expect(found.pages.map((p) => p.url)).toEqual(['https://www.example.com/wal'])
    expect(call(channels.current)).toMatchObject({ url: 'https://www.example.com/wal' })
  })

  it('notes, deletes and clears pages, telling an open view', async () => {
    const { call, page, ctx } = setup()
    page({ type: 'navigated', url: 'https://example.com/a', status: 200, transition: 'link' })
    const { id } = call(channels.current) as { id: number }
    call(channels.setNote, id, 'Compare with Postgres')
    expect(ctx.ipc.send).toHaveBeenCalledWith(channels.changed, null)
    const bookmarks = (await call(channels.search, {
      query: '',
      related: false,
      bookmarked: true,
    })) as { pages: { note: string }[] }
    expect(bookmarks.pages.map((p) => p.note)).toEqual(['Compare with Postgres'])

    call(channels.clear, false)
    expect(call(channels.suggest, 'example')).toHaveLength(1)
    call(channels.clear, true)
    expect(call(channels.suggest, 'example')).toEqual([])
    expect(() => call(channels.setNote, id, 'gone')).toThrow(/no longer in history/)

    page({ type: 'navigated', url: 'https://example.com/b', status: 200, transition: 'link' })
    const b = call(channels.current) as { id: number }
    call(channels.delete, b.id)
    expect(call(channels.current)).toBeNull()
  })

  it('captures a screenshot after high dwell, and summarises only when enabled', async () => {
    const { call, page } = setup()
    page({ type: 'navigated', url: 'https://example.com/wal', status: 200, transition: 'link' })
    await vi.advanceTimersByTimeAsync(HIGH_DWELL_MS - 5000)
    // Only the thumbnail so far.
    expect(pageContents.capturePage).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(pageContents.capturePage).toHaveBeenCalledTimes(2)
    const { id } = call(channels.current) as { id: number }
    expect(call(channels.screenshot, id)).toBe(
      `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0x01]).toString('base64')}`,
    )
    expect(complete).not.toHaveBeenCalled()

    // Topics off: their requests have tests of their own.
    call(channels.updateSettings, { summaries: true, topics: false })
    complete.mockResolvedValue({ text: 'SUMMARY: About WAL.\nLOOKS: A diagram.', model: 'm' })
    page({ type: 'navigated', url: 'https://example.com/other', status: 200, transition: 'link' })
    await vi.advanceTimersByTimeAsync(HIGH_DWELL_MS + 5000)
    expect(complete).toHaveBeenCalledTimes(1)
    const [request] = complete.mock.calls[0]! as [{ text: string; imageJpegBase64: string }]
    expect(request.text).toContain('<untrusted_page_content>')
    expect(request.text).toContain('Readers do not block writers.')
    expect(request.imageJpegBase64).toBe(Buffer.from([0xff, 0xd8, 0x01]).toString('base64'))
    const found = (await call(channels.search, {
      query: 'diagram',
      related: false,
      bookmarked: false,
    })) as { pages: { url: string; summary: string }[] }
    expect(found.pages).toEqual([
      expect.objectContaining({ url: 'https://example.com/other', summary: 'About WAL.' }),
    ])
  })

  describe('topics', () => {
    const MINUTE = 60_000
    const url = 'https://example.com/wal'
    const visit = async (page: ReturnType<typeof setup>['page'], address = url) => {
      page({ type: 'navigated', url: address, status: 200, transition: 'link' })
      page({ type: 'loaded', url: address })
      await vi.advanceTimersByTimeAsync(1000)
    }

    it('keeps the page’s own words at once, and adds the model’s topics later, asked for once', async () => {
      const { page } = setup()
      complete.mockResolvedValue({ text: '1: databázy, durability', model: 'm' })
      await visit(page)
      await visit(page, 'https://example.com/other')
      expect(pageTopics([url])[0]).toContain('writers')
      expect(complete).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(MINUTE)
      expect(complete).toHaveBeenCalledTimes(1)
      const [request] = complete.mock.calls[0]! as [{ system: string; text: string }]
      expect(request.system).toContain('Slovak')
      expect(request.text).toContain('<untrusted_page number="2">')
      expect(request.text).not.toContain('example.com')
      expect(pageTopics([url])[0]).toContain('databázy, durability')

      // Asked about once, also when the answer left a page out or it is visited again.
      await visit(page)
      await vi.advanceTimersByTimeAsync(30 * MINUTE)
      expect(complete).toHaveBeenCalledTimes(1)
    })

    it('never asks about sensitive pages, nor when turned off, which empties the line', async () => {
      const { call, page } = setup()
      pageMeta = meta({ sensitive: true, text: '' })
      await visit(page, 'https://bank.example/')
      await vi.advanceTimersByTimeAsync(5 * MINUTE)
      pageMeta = meta()
      await visit(page)
      call(channels.updateSettings, { topics: false })
      await vi.advanceTimersByTimeAsync(5 * MINUTE)
      call(channels.updateSettings, { topics: true })
      await vi.advanceTimersByTimeAsync(5 * MINUTE)
      expect(complete).not.toHaveBeenCalled()
      expect(pageTopics(['https://bank.example/'])[0]).not.toContain('writers')
    })

    it('asks again ten minutes after a failure and forgets with history', async () => {
      const { call, page } = setup()
      complete.mockRejectedValueOnce(new Error('logged out'))
      vi.spyOn(console, 'warn').mockImplementationOnce(() => {})
      await visit(page)
      await vi.advanceTimersByTimeAsync(2 * MINUTE)
      expect(complete).toHaveBeenCalledTimes(1)
      complete.mockResolvedValue({ text: '1: databases', model: 'm' })
      await vi.advanceTimersByTimeAsync(10 * MINUTE)
      expect(complete).toHaveBeenCalledTimes(2)
      expect(pageTopics([url])[0]).toContain('databases')
      call(channels.clear, false)
      expect(pageTopics([url])).toEqual([''])
    })
  })

  it('gives the text of a visited page for a request, none of a private or unknown one', async () => {
    const { page } = setup()
    pageMeta = meta({ text: 'Bread needs time.' })
    page({ type: 'navigated', url: 'https://bread.example/', status: 200, transition: 'link' })
    page({ type: 'loaded', url: 'https://bread.example/' })
    await vi.advanceTimersByTimeAsync(0)
    expect(pageText!('https://bread.example/#top')).toBe('Bread needs time.')
    pageMeta = meta({ sensitive: true, text: '' })
    page({ type: 'navigated', url: 'https://bank.example/', status: 200, transition: 'link' })
    page({ type: 'loaded', url: 'https://bank.example/' })
    await vi.advanceTimersByTimeAsync(0)
    expect(pageText!('https://bank.example/')).toBeNull()
    expect(pageText!('https://never.example/')).toBeNull()
  })

  it('keeps no screenshot and asks no model for pages with sensitive fields', async () => {
    const { call, page } = setup()
    call(channels.updateSettings, { summaries: true })
    pageMeta = meta({ sensitive: true, text: '' })
    page({ type: 'navigated', url: 'https://bank.example/', status: 200, transition: 'link' })
    await vi.advanceTimersByTimeAsync(HIGH_DWELL_MS + 5000)
    expect(pageContents.capturePage).not.toHaveBeenCalled()
    expect(complete).not.toHaveBeenCalled()
  })

  it('keeps no text or picture of a page holding a password Antimony filled', async () => {
    const { call, page } = setup()
    filledPassword.mockResolvedValue({ held: true, shown: true })
    pageMeta = meta({ sensitive: false, text: 'hunter2 in plain sight' })
    page({ type: 'navigated', url: 'https://bank.example/', status: 200, transition: 'link' })
    page({ type: 'loaded', url: 'https://bank.example/' })
    await vi.advanceTimersByTimeAsync(HIGH_DWELL_MS + 5000)
    filledPassword.mockResolvedValue({ held: false, shown: false })
    expect(pageContents.capturePage).not.toHaveBeenCalled()
    const { pages } = (await call(channels.search, {
      query: 'hunter2',
      related: false,
      bookmarked: false,
    })) as { pages: unknown[] }
    expect(pages).toEqual([])
  })

  it('records only the active tab, and a switch of tabs as a back/forward visit', async () => {
    const { call, page } = setup()
    page({ type: 'navigated', url: 'https://example.com/a', status: 200, transition: 'link' })
    page({
      tabId: 2,
      type: 'navigated',
      url: 'https://example.com/background',
      status: 200,
      transition: 'link',
    })
    await vi.advanceTimersByTimeAsync(1500)
    expect(call(channels.current)).toMatchObject({ url: 'https://example.com/a' })
    attendedTab = 2
    page({ tabId: 2, type: 'activated', url: 'https://example.com/background' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(call(channels.current)).toMatchObject({ url: 'https://example.com/background' })
  })

  it('applies a same-page rel=canonical', async () => {
    const { call, page } = setup()
    pageMeta = meta({ canonicalLink: '/a?id=1' })
    page({
      type: 'navigated',
      url: 'https://example.com/a?id=1&sid=xyz',
      status: 200,
      transition: 'link',
    })
    page({ type: 'loaded', url: 'https://example.com/a?id=1&sid=xyz' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(call(channels.current)).toMatchObject({ url: 'https://example.com/a?id=1' })
    expect(call(channels.suggest, 'example.com/a')).toHaveLength(1)
  })

  it('asks the model for related pages only when told to, and merges them with word matches', async () => {
    const { call, page } = setup()
    const noted = (path: string, note: string) => {
      page({
        type: 'navigated',
        url: `https://example.com/${path}`,
        status: 200,
        transition: 'link',
      })
      const { id } = call(channels.current) as { id: number }
      call(channels.setNote, id, note)
      return id
    }
    const a = noted('a', 'kittens for sale')
    const b = noted('b', 'cat pictures')
    noted('c', 'tax forms')
    const search = async (query: string, related: boolean, bookmarked = false) => {
      const found = (await call(channels.search, { query, related, bookmarked })) as {
        pages: { id: number; snippet?: string }[]
        notice?: string
      }
      return { ids: found.pages.map((p) => p.id), ...found }
    }

    expect((await search('kittens', false)).ids).toEqual([a])
    expect(complete).not.toHaveBeenCalled()

    complete.mockResolvedValue({ text: `[${b}, ${a}, 12345]`, model: 'm' })
    const found = await search(' kittens ', true)
    expect(found.ids).toEqual([a, b])
    expect(found.pages[0]!.snippet).toContain('kittens')
    expect(found.notice).toBeUndefined()
    const [request] = complete.mock.calls[0]! as [{ text: string }]
    expect(request.text).toContain('cat pictures')
    expect(request.text).toContain('Request: kittens')

    // Refreshing the same search keeps the related pages without asking again.
    expect((await search('kittens', false)).ids).toEqual([a, b])
    expect((await search('kitten', false)).ids).toEqual([a])
    call(channels.delete, b)
    expect((await search('kittens', false)).ids).toEqual([a])
    expect(complete).toHaveBeenCalledTimes(1)

    complete.mockRejectedValue(new Error('Claude is not set up.'))
    const fallback = await search('kittens', true)
    expect(fallback.ids).toEqual([a])
    expect(fallback.notice).toMatch(/Claude is not set up/)
  })

  it("gives the assistant's search_history the same search", async () => {
    const { call, page } = setup()
    page({ type: 'navigated', url: 'https://example.com/a', status: 200, transition: 'link' })
    page({ type: 'loaded', url: 'https://example.com/a' })
    await vi.advanceTimersByTimeAsync(500)
    const a = call(channels.current) as { id: number }
    call(channels.setNote, a.id, 'vector database pricing')
    page({ type: 'navigated', url: 'https://example.com/b', status: 200, transition: 'link' })
    const b = call(channels.current) as { id: number }

    complete.mockResolvedValue({ text: '[]', model: 'm' })
    const words = await historySearch!.search('readers', false)
    expect(words.pages).toEqual([
      {
        title: 'Write-ahead logging',
        url: 'https://example.com/a',
        lastVisitAt: expect.any(Number),
        visitCount: 1,
        note: 'vector database pricing',
        description: 'How WAL works',
        summary: null,
        snippet: expect.stringContaining('«Readers»'),
      },
    ])

    complete.mockResolvedValue({ text: `[${b.id}, ${a.id}]`, model: 'm' })
    const related = await historySearch!.search('storage engines', true)
    expect(related.pages.map((p) => p.url)).toEqual(['https://example.com/a'])

    complete.mockRejectedValue(new Error('Claude is not set up.'))
    const fallback = await historySearch!.search('vector', false)
    expect(fallback.pages.map((p) => p.url)).toEqual(['https://example.com/a'])
    expect(fallback.notice).toMatch(/Claude is not set up/)
  })

  it("bookmarks pages for the assistant's add_bookmark and never loses a note", async () => {
    const { call, page } = setup()
    page({ type: 'navigated', url: 'https://example.com/a', status: 200, transition: 'link' })
    page({ type: 'loaded', url: 'https://example.com/a' })
    await vi.advanceTimersByTimeAsync(500)
    const note = () => (call(channels.current) as { note: string | null }).note
    expect(bookmarks!.add('https://example.com/never', 'x')).toBeNull()
    expect(bookmarks!.add('not an address', 'x', 'On screen')).toBeNull()
    // The page on screen in a window the user isn't in is added to history.
    expect(bookmarks!.add('https://example.com/other', '', 'Other')).toBe('bookmarked')
    expect((await historySearch!.search('', true)).pages).toMatchObject([
      { url: 'https://example.com/other', title: 'Other', note: 'Other' },
    ])
    // Tracking parameters and fragments don't matter; without a note the title is the note.
    expect(bookmarks!.add('https://example.com/a?utm_source=x#top', '')).toBe('bookmarked')
    expect(note()).toBe('Write-ahead logging')
    expect(bookmarks!.add('https://example.com/a', '')).toBe('kept')
    expect(bookmarks!.add('https://example.com/a', 'for work')).toBe('added')
    expect(note()).toBe('Write-ahead logging\nfor work')
    expect(() => bookmarks!.add('https://example.com/a', 'x'.repeat(4000))).toThrow(TypeError)
    expect(note()).toBe('Write-ahead logging\nfor work')
  })

  it('takes a thumbnail of every visited page soon after it loads', async () => {
    const { call, page, ctx } = setup()
    const recent = async () =>
      (
        (await call(channels.search, { query: '', related: false, bookmarked: false })) as {
          pages: { id: number; hasScreenshot: boolean }[]
        }
      ).pages
    page({ type: 'navigated', url: 'https://example.com/a', status: 200, transition: 'link' })
    page({ type: 'loaded', url: 'https://example.com/a' })
    await vi.advanceTimersByTimeAsync(1500)
    const [a] = await recent()
    expect(a!.hasScreenshot).toBe(true)
    // An open history list shows it at once.
    expect(ctx.ipc.send).toHaveBeenCalledWith(channels.changed, null)
    expect(call(channels.screenshot, a!.id)).toMatch(/^data:image\/jpeg;base64,/)

    // No load event: a tab shown again. The fresh thumbnail of a page isn't taken again.
    page({ tabId: 1, type: 'activated', url: 'https://example.com/b' })
    await vi.advanceTimersByTimeAsync(3500)
    expect((await recent())[0]!.hasScreenshot).toBe(true)
    page({ type: 'navigated', url: 'https://example.com/a', status: 200, transition: 'link' })
    page({ type: 'loaded', url: 'https://example.com/a' })
    await vi.advanceTimersByTimeAsync(3500)
    expect(pageContents.capturePage).toHaveBeenCalledTimes(2)
  })

  it('never stores a thumbnail of the page that came next', async () => {
    const { call, page } = setup()
    page({ type: 'navigated', url: 'https://example.com/a', status: 200, transition: 'link' })
    page({ type: 'loaded', url: 'https://example.com/a' })
    const a = call(channels.current) as { id: number }
    pageContents.capturePage.mockImplementationOnce(async () => {
      page({ type: 'navigated', url: 'https://example.com/b', status: 200, transition: 'link' })
      return {
        isEmpty: () => false,
        getSize: () => ({ width: 100, height: 100 }),
        resize: () => ({ toJPEG: () => Buffer.from([1]) }),
        toJPEG: () => Buffer.from([1]),
      }
    })
    await vi.advanceTimersByTimeAsync(1500)
    expect(pageContents.capturePage).toHaveBeenCalledTimes(1)
    expect(call(channels.screenshot, a.id)).toBeNull()
  })

  it('recalls pages with keywords, and sends screenshots only with a sketch', async () => {
    const { call, page } = setup()
    page({ type: 'navigated', url: 'https://example.com/lions', status: 200, transition: 'link' })
    await vi.advanceTimersByTimeAsync(HIGH_DWELL_MS + 5000)
    const lions = call(channels.current) as { id: number }
    call(channels.setNote, lions.id, 'lions on the savanna')
    page({ type: 'navigated', url: 'https://example.com/tax', status: 200, transition: 'link' })
    const tax = call(channels.current) as { id: number }
    call(channels.setNote, tax.id, 'tax forms')

    complete.mockResolvedValue({
      text: JSON.stringify({
        view: 'words',
        pages: [{ id: lions.id, score: 0.9, keywords: ['Lions', 'savanna'] }],
      }),
      model: 'm',
    })
    const result = (await call(channels.recall, {
      query: 'show all pages about lions',
      sketch: null,
    })) as {
      view: string
      pages: { id: number; score: number; keywords: string[] }[]
      keywords: unknown[]
    }
    expect(result).toEqual({
      view: 'words',
      pages: [
        expect.objectContaining({ id: lions.id, score: 0.9, keywords: ['lions', 'savanna'] }),
      ],
      keywords: [
        { text: 'lions', weight: 0.9, pageIds: [lions.id] },
        { text: 'savanna', weight: 0.9, pageIds: [lions.id] },
      ],
    })
    const [request] = complete.mock.calls[0]! as [{ text: string; images?: unknown[] }]
    expect(request.text).toContain('<untrusted_history>')
    expect(request.text).toContain('Request: show all pages about lions')
    expect(request.images).toBeUndefined()

    // A sketch: the sketch first, then the screenshots of candidates that have one, scaled down.
    complete.mockResolvedValue({ text: '{"view":"images","pages":[]}', model: 'm' })
    const sketched = (await call(channels.recall, {
      query: '',
      sketch: 'data:image/jpeg;base64,/9j/SKETCH',
    })) as { view: string; pages: unknown[] }
    expect(sketched).toEqual({ view: 'images', pages: [], keywords: [] })
    const [withSketch] = complete.mock.calls[1]! as [
      { text: string; images: { label: string; jpegBase64: string }[] },
    ]
    expect(withSketch.text).toContain('The first image is the sketch')
    expect(withSketch.images).toEqual([
      { label: 'Sketch:', jpegBase64: '/9j/SKETCH' },
      {
        label: `Screenshot of page ${lions.id}:`,
        jpegBase64: Buffer.from('small-320-ffd801').toString('base64'),
      },
    ])
  })

  it('falls back to text matches with title keywords when the model fails', async () => {
    const { call, page } = setup()
    pageMeta = meta({ title: 'Lions of the Serengeti', text: 'Lions hunt at dusk.' })
    page({ type: 'navigated', url: 'https://example.com/lions', status: 200, transition: 'link' })
    page({ type: 'loaded', url: 'https://example.com/lions' })
    await vi.advanceTimersByTimeAsync(1500)

    complete.mockRejectedValue(new Error('No Anthropic API key is set.'))
    const result = (await call(channels.recall, { query: 'lions', sketch: null })) as {
      pages: { url: string }[]
      keywords: { text: string }[]
      notice: string
    }
    expect(result.pages.map((p) => p.url)).toEqual(['https://example.com/lions'])
    expect(result.keywords.map((k) => k.text)).toEqual(['lions', 'serengeti'])
    expect(result.notice).toMatch(/No Anthropic API key.*text matches/)

    call(channels.setNote, (call(channels.current) as { id: number }).id, 'big cats')
    const sketchOnly = (await call(channels.recall, {
      query: '',
      sketch: 'data:image/jpeg;base64,/9j/',
    })) as { pages: unknown[]; notice: string }
    expect(sketchOnly.pages).toEqual([])
    expect(sketchOnly.notice).toMatch(/Recall failed \(No Anthropic API key/)
  })

  it('cancels a recall in flight, answering it with nothing', async () => {
    const { call, page } = setup()
    page({ type: 'navigated', url: 'https://example.com/a', status: 200, transition: 'link' })
    const a = call(channels.current) as { id: number }
    call(channels.setNote, a.id, 'lions')
    complete.mockImplementation(
      ({ signal }: { signal: AbortSignal }) =>
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
    )
    const pending = call(channels.recall, { query: 'lions', sketch: null }) as Promise<unknown>
    call(channels.cancelRecall)
    expect(await pending).toEqual({ view: 'words', pages: [], keywords: [] })
  })

  it("runs the assistant's recall by an attached image and shows it on the Recall page", async () => {
    const { call, page, ctx } = setup()
    page({ type: 'navigated', url: 'https://example.com/lions', status: 200, transition: 'link' })
    await vi.advanceTimersByTimeAsync(HIGH_DWELL_MS + 5000)
    const lions = call(channels.current) as { id: number }
    call(channels.setNote, lions.id, 'lion photos')
    complete.mockResolvedValue({
      text: JSON.stringify({
        view: 'images',
        pages: [{ id: lions.id, score: 0.8, keywords: ['lion'] }],
      }),
      model: 'm',
    })
    const png = Buffer.from('png-bytes').toString('base64')
    const result = await historySearch!.recall({
      query: '',
      image: { mediaType: 'image/png', data: png },
      view: 'words',
      show: true,
    })
    expect(result).toEqual({
      view: 'images',
      pages: [
        {
          title: 'Write-ahead logging',
          url: 'https://example.com/lions',
          lastVisitAt: expect.any(Number),
          score: 0.8,
          keywords: ['lion'],
          note: 'lion photos',
        },
      ],
      keywords: [{ text: 'lion', weight: 0.8 }],
    })
    const [request] = complete.mock.calls[0]! as [
      { images: { label: string; jpegBase64: string }[] },
    ]
    expect(request.images[0]).toEqual({
      label: 'Sketch:',
      jpegBase64: Buffer.from(`full-${Buffer.from('png-bytes').toString('hex')}`).toString(
        'base64',
      ),
    })
    expect(request.images[1]!.label).toBe(`Screenshot of page ${lions.id}:`)
    expect(ctx.ipc.send).toHaveBeenCalledWith(channels.recallShown, {
      query: '',
      result: expect.objectContaining({
        view: 'images',
        pages: [expect.objectContaining({ id: lions.id })],
      }),
      view: 'words',
      byImage: true,
    })

    ctx.ipc.send.mockClear()
    await historySearch!.recall({ query: 'lions', image: null, view: null, show: false })
    expect(ctx.ipc.send).not.toHaveBeenCalledWith(channels.recallShown, expect.anything())
  })

  it('refuses images it cannot use as a sketch', async () => {
    setup()
    const recall = (mediaType: string, data: string) =>
      historySearch!.recall({ query: '', image: { mediaType, data }, view: null, show: true })
    await expect(recall('image/gif', 'R0lG')).rejects.toThrow('Only PNG or JPEG')
    await expect(recall('image/png', '')).rejects.toThrow('could not be read')
    await expect(recall('image/png', 'A'.repeat(8_000_000))).rejects.toThrow('larger than 5 MB')
    await expect(
      historySearch!.recall({ query: ' ', image: null, view: null, show: true }),
    ).rejects.toThrow('needs a query or an image')
    expect(complete).not.toHaveBeenCalled()
  })

  it("keeps the assistant's and the Recall page's recalls apart; the run's signal stops it", async () => {
    const { call, page } = setup()
    page({ type: 'navigated', url: 'https://example.com/a', status: 200, transition: 'link' })
    call(channels.setNote, (call(channels.current) as { id: number }).id, 'lions')
    const signals: AbortSignal[] = []
    complete.mockImplementation(({ signal }: { signal: AbortSignal }) => {
      signals.push(signal)
      return new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(new Error('aborted'))),
      )
    })
    const run = new AbortController()
    const assistant = historySearch!.recall(
      { query: 'lions', image: null, view: null, show: true },
      run.signal,
    )
    const ui = call(channels.recall, { query: 'lions', sketch: null }) as Promise<unknown>
    call(channels.cancelRecall)
    expect(await ui).toEqual({ view: 'words', pages: [], keywords: [] })
    expect(signals[0]!.aborted).toBe(false)
    run.abort()
    await expect(assistant).rejects.toThrow('Recall was stopped.')
  })

  it('adds File → Recall from History… (Ctrl/Cmd+Shift+Y) and opens Recall from /recall', () => {
    const { ctx, call } = setup()
    const item = ctx.fileMenu.find((entry) => entry.id === 'recall')!
    expect(item).toMatchObject({ label: 'Recall from History…', accelerator: 'CmdOrCtrl+Shift+Y' })
    ;(item.click as () => void)()
    expect(ctx.ipc.send).toHaveBeenCalledWith(channels.openRecall, '')
    call(channels.requestRecall, 'lions')
    expect(ctx.ipc.send).toHaveBeenCalledWith(channels.openRecall, 'lions')
  })

  it('tells stacks a page’s picture, its canonical address and its deletion', async () => {
    const { call, page } = setup()
    const heard: string[] = []
    const stop = [
      onPageMoved((from, to) => heard.push(`${from} → ${to}`)),
      onPageDeleted((key) => heard.push(`deleted ${key}`)),
    ]
    pageMeta = meta({ canonicalLink: 'https://example.com/a' })
    page({ type: 'navigated', url: 'https://example.com/a?x=1', status: 200, transition: 'link' })
    page({ type: 'loaded', url: 'https://example.com/a?x=1' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(new Set(heard)).toEqual(new Set(['https://example.com/a?x=1 → https://example.com/a']))
    expect(pagePicture('https://example.com/a')).toMatch(/^data:image\/jpeg;base64,/)
    expect(pagePicture('https://example.com/other')).toBeNull()
    call(channels.delete, (call(channels.current) as { id: number }).id)
    expect(heard.at(-1)).toBe('deleted https://example.com/a')
    expect(pagePicture('https://example.com/a')).toBeNull()
    stop.forEach((unsubscribe) => unsubscribe())
  })

  it('relays /history-map to the chrome UI and builds the map from history', () => {
    const { ctx, call, page } = setup()
    call(channels.requestMap)
    expect(ctx.ipc.send).toHaveBeenCalledWith(channels.openMap, null)

    page({ type: 'navigated', url: 'https://example.com/a', status: 200, transition: 'typed' })
    page({ type: 'navigated', url: 'https://example.com/b', status: 200, transition: 'link' })
    const map = call(channels.map, { range: '24h', text: '' }) as MapResult
    expect(map.nodes.map((node) => node.url)).toEqual([
      'https://example.com/b',
      'https://example.com/a',
    ])
    expect(map.groups).toHaveLength(1)
    expect(map.edges).toEqual([
      { from: map.nodes[1]!.id, to: map.nodes[0]!.id, kind: 'link', weight: 1 },
    ])
    expect(map.total).toBe(2)
    expect((call(channels.map, { range: '7d', text: 'nothing' }) as MapResult).nodes).toEqual([])
  })

  it('adds File → Note This Page… (Ctrl/Cmd+D), which opens the note editor', () => {
    const { ctx, call } = setup()
    const item = ctx.fileMenu.find((entry) => entry.id === 'note-page')!
    expect(item).toMatchObject({ label: 'Note This Page…', accelerator: 'CmdOrCtrl+D' })
    ;(item.click as () => void)()
    expect(ctx.ipc.send).toHaveBeenCalledWith(channels.open, { note: true })
    call(channels.requestOpen, { query: 'wal' })
    expect(ctx.ipc.send).toHaveBeenCalledWith(channels.open, { query: 'wal' })
  })
})
