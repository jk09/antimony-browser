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
  fake.api.stacks.historyPicture.mockImplementation(async (_id: string, pageId: number) =>
    pageId === 1 ? 'data:image/jpeg;base64,AAAA' : null,
  )
  render(<StackHistoryView />)
  await act(async () => {})
  expect(screen.queryByRole('region', { name: 'Stack history' })).toBeNull()
  act(() => fake.emit.stackHistory(query))
  await screen.findByRole('list', { name: /^Pages of/ }).catch(() => {})
  return fake
}
const cards = (name: string) => screen.findByRole('list', { name: `Pages of ${name}` })

describe('StackHistoryView', () => {
  it('lists open and closed stacks and shows the pages of the selected one with pictures', async () => {
    const { api } = await open()
    expect(api.stacks.history).toHaveBeenCalledWith('')
    expect(await within(await cards('lions')).findByText('Mane')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^maths.*closed/ }))
    const list = await cards('maths')
    await within(list).findByText('Gauss')
    await waitFor(() => expect(list.querySelectorAll('img')).toHaveLength(1))
    expect(list.querySelector('.history-letter')!.textContent).toBe('S')
    expect(within(list).getByRole('button', { name: /Gauss/ }).textContent).toContain('closed')
  })

  it('restores a closed stack, or opens one of its pages, and closes', async () => {
    const { api, emit } = await open([stack('maths', { closedAt: 5 })])
    fireEvent.click(screen.getByRole('button', { name: 'Restore stack' }))
    expect(api.stacks.restore).toHaveBeenCalledWith('maths')
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Stack history' })).toBeNull())
    act(() => emit.stackHistory(''))
    fireEvent.click(await within(await cards('maths')).findByRole('button', { name: /Gauss/ }))
    expect(api.stacks.restorePage).toHaveBeenCalledWith('maths', 2)
  })

  it('shows only the matching pages of a stack found by its pages', async () => {
    await open([stack('maths', { named: false })], 'gauss')
    const list = await cards('maths')
    await within(list).findByText('Gauss')
    expect(within(list).queryByText('Euler')).toBeNull()
    expect(screen.getByText('1 of 2 pages match')).toBeTruthy()
  })

  it('deletes closed stacks only and refreshes when stacks change', async () => {
    const { api, emit } = await open()
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^maths/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(api.stacks.deleteRecord).toHaveBeenCalledWith('maths')
    api.stacks.history.mockResolvedValue([])
    act(() => emit.stacks({ current: null, stacks: [], recent: [] }))
    expect(await screen.findByText('No stacks yet.')).toBeTruthy()
  })

  it('keeps stacks from being opened while the assistant runs', async () => {
    const { emit } = await open()
    act(() => emit.state({ status: 'running' } as never))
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
