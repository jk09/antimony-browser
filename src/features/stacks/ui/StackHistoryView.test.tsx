// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi } from '../../../app/renderer/fake-api'
import type { RecordedPage, RecordedStack } from '../ipc'
import { StackHistoryView } from './StackHistoryView'

const stack = (id: string, overrides: Partial<RecordedStack> = {}): RecordedStack => ({
  id,
  name: id,
  title: `Root of ${id}`,
  pages: 2,
  lastUsedAt: 1,
  closedAt: null,
  named: true,
  summary: `Pages of ${id}`,
  summarized: false,
  ...overrides,
})
const page = (id: number, title: string, closed = false): RecordedPage => ({
  id,
  url: `https://site.example/${id}`,
  title,
  openedAt: 1,
  lastVisitedAt: 2,
  closed,
})

afterEach(cleanup)

async function open(stacks = [stack('lions'), stack('maths', { closedAt: 5 })], query = '') {
  const fake = fakeApi()
  fake.api.stacks.history.mockResolvedValue(stacks)
  fake.api.stacks.historyPages.mockImplementation(async (id: string) =>
    id === 'maths' ? [page(1, 'Euler'), page(2, 'Gauss', true)] : [page(1, 'Mane')],
  )
  fake.api.stacks.historyCovers.mockResolvedValue([
    { id: 1, url: 'https://site.example/1', picture: 'data:image/jpeg;base64,AAAA' },
    { id: 2, url: 'https://www.other.example/2', picture: null },
  ])
  fake.api.stacks.historyPicture.mockImplementation(async (_id: string, pageId: number) =>
    pageId === 1 ? 'data:image/jpeg;base64,AAAA' : null,
  )
  render(<StackHistoryView />)
  await act(async () => {})
  expect(screen.queryByRole('region', { name: 'Stack history' })).toBeNull()
  act(() => fake.emit.stackHistory(query))
  await screen.findAllByRole('button', { name: /tabs/ })
  return fake
}
const pick = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const cards = (name: string) => screen.findByRole('list', { name: `Pages of ${name}` })

describe('StackHistoryView', () => {
  it('shows a square per stack with pictures, name, number of tabs, state and summary', async () => {
    const { api } = await open()
    expect(api.stacks.history).toHaveBeenCalledWith('')
    const squares = within(screen.getByRole('list', { name: 'Stacks' })).getAllByRole('button')
    expect(squares.map((square) => square.textContent)).toEqual([
      expect.stringMatching(/lions2 tabs · openPages of lions$/),
      expect.stringMatching(/maths2 tabs · closed .*Pages of maths$/),
    ])
    await waitFor(() => expect(squares[0]!.querySelectorAll('img')).toHaveLength(1))
    expect(squares[0]!.querySelector('.history-letter')!.textContent).toBe('O')
    expect(api.stacks.historyPages).not.toHaveBeenCalled()
  })

  it('opens a stack’s pages from its square and goes back, focus following', async () => {
    await open()
    pick(/^maths.*closed/)
    const list = await cards('maths')
    await within(list).findByText('Gauss')
    await waitFor(() => expect(list.querySelectorAll('img')).toHaveLength(1))
    expect(list.querySelector('.history-letter')!.textContent).toBe('S')
    expect(within(list).getByRole('button', { name: /Gauss/ }).textContent).toContain('closed')
    expect(screen.queryByRole('list', { name: 'Stacks' })).toBeNull()
    const back = screen.getByRole('button', { name: /All stacks/ })
    expect(document.activeElement).toBe(back)
    fireEvent.keyDown(back, { key: 'Escape' })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^maths/ }))
    pick(/^maths/)
    pick(/All stacks/)
    pick(/^maths/)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'x' } })
    expect(screen.getByRole('list', { name: 'Stacks' })).toBeTruthy()
  })

  it('writes summaries on a click only, for the stacks without a current one', async () => {
    const { api, emit } = await open([
      stack('lions', { summarized: true }),
      stack('maths'),
      stack('art'),
    ])
    expect(screen.getByText(/titles and sites of 2 stacks/)).toBeTruthy()
    expect(api.stacks.summarizeHistory).not.toHaveBeenCalled()
    let finish = () => {}
    api.stacks.summarizeHistory.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)))
    pick(/^Write summaries/)
    expect(api.stacks.summarizeHistory).toHaveBeenCalledWith(['maths', 'art'])
    const busy = screen.getByRole('button', { name: 'Writing summaries…' })
    expect((busy as HTMLButtonElement).disabled).toBe(true)
    api.stacks.history.mockResolvedValue([
      stack('maths', { summary: 'Proofs by Euler.', summarized: true }),
    ])
    act(() => emit.stacks({ current: null, stacks: [], recent: [] }))
    expect(await screen.findByText('Proofs by Euler.')).toBeTruthy()
    await act(async () => finish())
    expect(screen.queryByRole('button', { name: /summaries/ })).toBeNull()
  })

  it('says why summaries could not be written', async () => {
    const { api } = await open()
    api.stacks.summarizeHistory.mockRejectedValue(new Error('Not logged in'))
    pick(/^Write summaries/)
    expect((await screen.findByRole('alert')).textContent).toBe('Not logged in')
    expect(screen.getByRole('button', { name: 'Write summaries' })).toBeTruthy()
  })

  it('restores a closed stack, or opens one of its pages, and stays open', async () => {
    const { api, emit } = await open([stack('maths', { closedAt: 5 })])
    pick(/^maths/)
    pick(/^Restore stack$/)
    expect(api.stacks.restore).toHaveBeenCalledWith('maths')
    act(() => emit.leaveSystem())
    expect(screen.queryByRole('region', { name: 'Stack history' })).toBeNull()
    act(() => emit.stackHistory(''))
    fireEvent.click(await screen.findByRole('button', { name: /^maths/ }))
    fireEvent.click(await within(await cards('maths')).findByRole('button', { name: /Gauss/ }))
    expect(api.stacks.restorePage).toHaveBeenCalledWith('maths', 2)
  })

  it('shows only the matching pages of a stack found by its pages', async () => {
    await open([stack('maths', { named: false })], 'gauss')
    pick(/^maths/)
    const list = await cards('maths')
    await within(list).findByText('Gauss')
    expect(within(list).queryByText('Euler')).toBeNull()
    expect(screen.getByText('1 of 2 tabs match')).toBeTruthy()
  })

  it('deletes closed stacks only and refreshes when stacks change', async () => {
    const { api, emit } = await open()
    pick(/^lions/)
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
    pick(/All stacks/)
    pick(/^maths/)
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(api.stacks.deleteRecord).toHaveBeenCalledWith('maths')
    api.stacks.history.mockResolvedValue([])
    act(() => emit.stacks({ current: null, stacks: [], recent: [] }))
    expect(await screen.findByText('No stacks yet.')).toBeTruthy()
  })

  it('keeps stacks from being opened while the assistant runs', async () => {
    const { emit } = await open()
    act(() => emit.state({ status: 'running' } as never))
    pick(/^lions/)
    expect(
      (screen.getByRole('button', { name: 'Switch to stack' }) as HTMLButtonElement).disabled,
    ).toBe(true)
    expect(
      ((await screen.findByText('Mane')).closest('button') as HTMLButtonElement).disabled,
    ).toBe(true)
  })

  it('leads to the pages view with the same search and closes on Escape', async () => {
    const { api, emit } = await open(undefined, 'lion')
    fireEvent.click(screen.getByRole('button', { name: 'Pages' }))
    expect(api.history.requestOpen).toHaveBeenCalledWith({ query: 'lion' })
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Stack history' })).toBeNull())
    act(() => emit.stackHistory(''))
    const field = await screen.findByRole('searchbox', { name: 'Search stack history' })
    expect(document.activeElement).toBe(field)
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Stack history' })).toBeNull()
  })
})
