// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi } from '../../../app/renderer/fake-api'
import { SNIPPET_END, SNIPPET_START, type HistoryPage } from '../ipc'
import { formatDwell, HistoryView } from './HistoryView'

afterEach(cleanup)

const page = (overrides: Partial<HistoryPage> = {}): HistoryPage => ({
  id: 1,
  url: 'https://www.sqlite.org/wal.html',
  title: 'Write-Ahead Logging',
  description: 'How WAL works',
  lastVisitAt: Date.UTC(2026, 8, 30, 10),
  visitCount: 3,
  dwellMs: 125_000,
  note: null,
  summary: null,
  hasScreenshot: true,
  ...overrides,
})

async function openView(request: { query?: string; note?: boolean } = {}) {
  const fake = fakeApi()
  fake.api.history.search.mockResolvedValue({
    pages: [
      page({ snippet: `readers do not ${SNIPPET_START}block${SNIPPET_END} writers` }),
      page({
        id: 2,
        url: 'https://example.com/cats',
        title: 'Cats',
        note: 'Ask Ana',
        hasScreenshot: false,
      }),
    ],
  } as never)
  fake.api.history.screenshot.mockResolvedValue('data:image/jpeg;base64,AAAA' as never)
  render(<HistoryView />)
  await act(async () => {})
  act(() => fake.emit.historyOpen(request))
  return fake
}

describe('HistoryView', () => {
  it('stays closed until opened', () => {
    fakeApi()
    render(<HistoryView />)
    expect(screen.queryByRole('region', { name: 'History' })).toBeNull()
  })

  it('searches as you type and lists pages with snippet, note, visits and thumbnail', async () => {
    const { api } = await openView({ query: 'block' })
    await waitFor(() =>
      expect(api.history.search).toHaveBeenLastCalledWith({
        query: 'block',
        related: false,
        bookmarked: false,
      }),
    )
    const results = await screen.findByRole('list', { name: 'History results' })
    const rows = within(results).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.querySelector('mark')!.textContent).toBe('block')
    expect(rows[0]!.textContent).toContain('sqlite.org/wal.html')
    expect(rows[0]!.textContent).toContain('3 visits')
    expect(rows[0]!.textContent).toContain('2 min')
    expect(rows[1]!.textContent).toContain('📌 Ask Ana')
    await waitFor(() => expect(rows[0]!.querySelector('img')).not.toBeNull())
    expect(api.history.screenshot).toHaveBeenCalledTimes(1)

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search history' }), {
      target: { value: 'cats' },
    })
    await waitFor(() =>
      expect(api.history.search).toHaveBeenLastCalledWith({
        query: 'cats',
        related: false,
        bookmarked: false,
      }),
    )
    fireEvent.click(screen.getByRole('checkbox', { name: 'Bookmarks' }))
    await waitFor(() =>
      expect(api.history.search).toHaveBeenLastCalledWith({
        query: 'cats',
        related: false,
        bookmarked: true,
      }),
    )
    expect(screen.getByRole('heading').textContent).toBe('Bookmarks')
  })

  it('opens a page, edits its note and deletes it', async () => {
    const { api } = await openView()
    fireEvent.click(await screen.findByRole('button', { name: 'Cats' }))
    await waitFor(() => expect(api.navigation.go).toHaveBeenCalledWith('https://example.com/cats'))

    fireEvent.click(screen.getByRole('button', { name: 'Add note' }))
    const editor = screen.getByRole('textbox', { name: 'Note for Write-Ahead Logging' })
    fireEvent.change(editor, { target: { value: 'Compare with Postgres' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }))
    await waitFor(() =>
      expect(api.history.setNote).toHaveBeenCalledWith(1, 'Compare with Postgres'),
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Add note' }))
    fireEvent.click(screen.getByRole('button', { name: 'Bookmark' }))
    await waitFor(() => expect(api.history.setNote).toHaveBeenLastCalledWith(1, 'Bookmark'))

    fireEvent.click(screen.getByRole('button', { name: 'Edit note' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove note' }))
    await waitFor(() => expect(api.history.setNote).toHaveBeenLastCalledWith(2, null))

    const searches = api.history.search.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: 'Delete Cats from history' }))
    await waitFor(() => expect(api.history.delete).toHaveBeenCalledWith(2))
    await waitFor(() => expect(api.history.search.mock.calls.length).toBeGreaterThan(searches))
  })

  it('has one search: words as you type, related pages merged in on Enter', async () => {
    const { api } = await openView({ query: 'blue pricing table' })
    await waitFor(() => expect(api.history.search).toHaveBeenCalled())
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.getByText('Enter also finds related pages')).toBeTruthy()

    let answer = (_: unknown) => {}
    api.history.search.mockImplementation(((request: { related: boolean }) =>
      request.related
        ? new Promise((resolve) => (answer = resolve))
        : Promise.resolve({ pages: [page({ title: 'Word match' })] })) as never)
    fireEvent.submit(screen.getByRole('search'))
    expect(api.history.search).toHaveBeenLastCalledWith({
      query: 'blue pricing table',
      related: true,
      bookmarked: false,
    })
    // The word matches stay in view while the model works.
    expect(await screen.findByRole('button', { name: 'Word match' })).toBeTruthy()
    expect(screen.getByText('Looking for related pages…')).toBeTruthy()
    await act(async () =>
      answer({
        pages: [page({ title: 'Word match' }), page({ id: 3, title: 'Related page' })],
        notice: 'Could not look for related pages (x); showing pages with these words.',
      }),
    )
    expect(screen.getByRole('button', { name: 'Related page' })).toBeTruthy()
    expect(screen.getByText(/showing pages with these words/)).toBeTruthy()
    expect(screen.queryByText('Looking for related pages…')).toBeNull()
  })

  it('drops the answer for a query that has changed, and typing never asks the model', async () => {
    const { api } = await openView({ query: 'blue' })
    await waitFor(() => expect(api.history.search).toHaveBeenCalled())
    let answer = (_: unknown) => {}
    api.history.search.mockImplementation(((request: { related: boolean }) =>
      request.related
        ? new Promise((resolve) => (answer = resolve))
        : Promise.resolve({ pages: [page({ title: 'Word match' })] })) as never)
    fireEvent.submit(screen.getByRole('search'))
    api.history.search.mockClear()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'green' } })
    await act(async () => answer({ pages: [page({ title: 'Stale' })] }))
    await waitFor(() =>
      expect(api.history.search.mock.calls).toEqual([
        [{ query: 'green', related: false, bookmarked: false }],
      ]),
    )
    expect(screen.queryByRole('button', { name: 'Stale' })).toBeNull()
  })

  it("shows the site's letter for a page without a picture", async () => {
    await openView()
    const rows = await screen.findAllByRole('listitem')
    await waitFor(() => expect(rows[0]!.querySelector('.history-thumb img')).not.toBeNull())
    expect(rows[0]!.querySelector('.history-letter')).toBeNull()
    expect(rows[1]!.querySelector('.history-thumb')!.textContent).toBe('E')
  })

  it('opens a page in the stack that has it, but not while the assistant runs', async () => {
    const { api, emit } = await openView()
    api.stacks.openVisited.mockResolvedValue(true)
    const cats = await screen.findByRole('button', { name: 'Cats' })
    await act(async () => fireEvent.click(cats))
    expect(api.stacks.openVisited).toHaveBeenCalledWith('https://example.com/cats')
    expect(api.navigation.go).not.toHaveBeenCalled()
    act(() => emit.state({ status: 'running' } as never))
    await act(async () => fireEvent.click(cats))
    expect(api.stacks.openVisited).toHaveBeenCalledTimes(1)
    expect(api.navigation.go).toHaveBeenCalledWith('https://example.com/cats')
  })

  it('opens a page without closing, keeps its search while left, and closes with Escape', async () => {
    const { api, emit } = await openView({ query: 'wal' })
    fireEvent.click(await screen.findByRole('button', { name: 'Write-Ahead Logging' }))
    await waitFor(() =>
      expect(api.navigation.go).toHaveBeenCalledWith('https://www.sqlite.org/wal.html'),
    )
    act(() => emit.leaveSystem())
    expect(screen.queryByRole('region', { name: 'History' })).toBeNull()
    await act(() => api.stacks.openSystemPage('history'))
    const search = screen.getByRole('searchbox') as HTMLInputElement
    expect(search.value).toBe('wal')
    expect(document.activeElement).toBe(search)
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(document.querySelector('.history-view')).toBeNull()
  })
})

describe('formatDwell', () => {
  it.each([
    [12_400, '12 s'],
    [125_000, '2 min'],
    [3_600_000, '1 h'],
    [4_800_000, '1 h 20 min'],
  ])('%i ms is %s', (ms, text) => {
    expect(formatDwell(ms)).toBe(text)
  })
})
