// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeApi, idleState } from '../../../app/renderer/fake-api'
import type { StackRow, StacksState } from '../ipc'
import { StacksPanel } from './StacksPanel'

/** The view over the page: another document, as from `window.open` (main makes it a view). */
let overlays: HTMLIFrameElement[] = []
beforeEach(() => {
  overlays = []
  vi.spyOn(window, 'open').mockImplementation(() => {
    const frame = document.body.appendChild(document.createElement('iframe'))
    overlays.push(frame)
    const view = frame.contentWindow!
    view.close = () => frame.remove()
    return view
  })
})
const overlay = () => within(overlays.at(-1)!.contentDocument!.body)

afterEach(() => {
  cleanup()
  overlays.forEach((frame) => frame.remove())
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const row = (id: number, depth: number, last = true): StackRow => ({
  id,
  url: `https://site.example/${id}`,
  title: `Page ${id}`,
  depth,
  last,
})
// 1 → 2 → 3, 1 → 4 → 5
const all = [row(1, 0), row(2, 1, false), row(3, 2), row(4, 1), row(5, 2)]

const state = (rows: StackRow[], activeId: number): StacksState => ({
  current: { id: 's1', name: 'page-1', rows, activeId },
  stacks: [
    {
      id: 's1',
      name: 'page-1',
      rootTitle: 'Page 1',
      pages: rows.length,
      audio: 'playing',
      color: 'blue',
      icon: 'star',
    },
  ],
  recent: ['s1'],
  breadcrumbs: true,
})

async function renderPanel(stacks: StacksState) {
  const fake = fakeApi({ stacks })
  render(<StacksPanel />)
  await act(async () => {})
  return fake
}

const trail = () => within(screen.getByRole('tree', { name: 'Navigation stack' }))
const crumbs = () =>
  trail()
    .getAllByRole('treeitem')
    .map(
      (item) => item.querySelector('.stack-row-title')!.textContent + (item.ariaCurrent ? '*' : ''),
    )
const branches = () => screen.queryByRole('tree', { name: 'Other branches' })
const focused = () => document.activeElement?.getAttribute('data-row-id')
const press = (key: string) => {
  fireEvent.keyDown(document.activeElement!, { key })
  return focused()
}

describe('Breadcrumbs', () => {
  it('pins pages and closes the others like the list', async () => {
    const { api } = await renderPanel(
      state(
        all.map((each) => (each.id === 1 ? { ...each, pinned: true as const } : each)),
        3,
      ),
    )
    expect(trail().getByRole('button', { name: 'Pin Page 1' }).ariaPressed).toBe('true')
    fireEvent.click(trail().getByRole('button', { name: 'Pin Page 3' }))
    expect(api.stacks.setPinned).toHaveBeenLastCalledWith(3, true)
    expect(api.stacks.goToNode).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Close 4 unpinned' }))
    expect(api.stacks.closeUnpinned).toHaveBeenCalledOnce()
  })

  it('switches between the list and the breadcrumbs with a button that keeps the focus', async () => {
    const { api, emit } = await renderPanel(state(all, 3))
    expect(screen.queryByRole('separator')).toBeNull()
    const button = screen.getByRole('button', { name: 'Show pages as a list' })
    button.focus()
    fireEvent.click(button)
    expect(api.stacks.setBreadcrumbs).toHaveBeenLastCalledWith(false)
    const { breadcrumbs: _, ...list } = state(all, 3)
    act(() => emit.stacks(list))
    expect(screen.getByRole('separator', { name: 'Resize stacks panel' })).toBeTruthy()
    expect(trail().getAllByRole('treeitem')).toHaveLength(5)
    const back = screen.getByRole('button', { name: 'Show pages as breadcrumbs' })
    expect(document.activeElement).toBe(back)
    fireEvent.click(back)
    expect(api.stacks.setBreadcrumbs).toHaveBeenLastCalledWith(true)
  })

  it('shows the way to the current page and keeps the pages after it when going back', async () => {
    const { api, emit } = await renderPanel(state(all, 3))
    expect(crumbs()).toEqual(['Page 1', 'Page 2', 'Page 3*'])
    fireEvent.click(trail().getByText('Page 1'))
    expect(api.stacks.goToNode).toHaveBeenCalledWith(1)
    act(() => emit.stacks(state(all, 1)))
    expect(crumbs()).toEqual(['Page 1*', 'Page 2', 'Page 3'])
    act(() => emit.stacks(state(all, 4)))
    expect(crumbs()).toEqual(['Page 1', 'Page 4*', 'Page 5'])
  })

  it('lists the other branches of a page under the row', async () => {
    const { api } = await renderPanel(state(all, 3))
    const button = screen.getByRole('button', { name: '2 more pages opened from Page 1' })
    expect(screen.getAllByRole('button', { name: /more page/ })).toHaveLength(1)
    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(focused()).toBe('4')
    fireEvent.click(within(branches()!).getByRole('button', { name: 'Close Page 5' }))
    expect(api.stacks.closeNode).toHaveBeenCalledWith(5)
    fireEvent.click(within(branches()!).getByText('Page 5'))
    expect(api.stacks.goToNode).toHaveBeenCalledWith(5)
    expect(branches()).toBeNull()

    fireEvent.click(button)
    fireEvent.click(button)
    expect(branches()).toBeNull()
    fireEvent.click(button)
    fireEvent.pointerDown(document.body)
    expect(branches()).toBeNull()
    fireEvent.click(button)
    fireEvent.blur(window)
    expect(branches()).toBeNull()
  })

  it('walks the row and the branches with the keys', async () => {
    const { api, emit } = await renderPanel(state(all, 3))
    act(() => emit.stackCommand('focus-tree'))
    expect(focused()).toBe('3')
    expect(press('ArrowRight')).toBe('3')
    expect(press('ArrowLeft')).toBe('2')
    // No other branches here.
    expect(press('ArrowDown')).toBe('2')
    expect(press('Home')).toBe('1')
    expect(press('End')).toBe('3')
    press('Home')
    expect(press('ArrowDown')).toBe('4')
    expect(press('ArrowRight')).toBe('5')
    expect(press('Escape')).toBe('1')
    expect(branches()).toBeNull()
    expect(api.prompt.focusPage).not.toHaveBeenCalled()
    press('ArrowDown')
    press('Enter')
    expect(api.stacks.goToNode).toHaveBeenLastCalledWith(4)
    expect(focused()).toBe('1')
    press('Escape')
    expect(api.prompt.focusPage).toHaveBeenCalledOnce()
    const keys = document.getElementById(
      screen.getByRole('tree').getAttribute('aria-describedby')!,
    )!
    expect(keys.textContent).toContain('↓ other branches')
    press('Delete')
    expect(api.stacks.closeNode).toHaveBeenLastCalledWith(1)
  })

  it('opens the crumb beside the current one with Alt+← and Alt+→, also before the last one came', async () => {
    const { api, emit } = await renderPanel(state(all, 3))
    const opened = () => api.stacks.goToNode.mock.calls.map(([id]) => id)
    act(() => emit.stackCommand('page-forward'))
    expect(opened()).toEqual([])
    act(() => emit.stackCommand('page-back'))
    act(() => emit.stackCommand('page-back'))
    act(() => emit.stackCommand('page-back'))
    expect(opened()).toEqual([2, 1])
    act(() => emit.stacks(state(all, 1)))
    // Along the row, though page 4 was opened later than 2.
    act(() => emit.stackCommand('page-forward'))
    expect(opened()).toEqual([2, 1, 2])
    expect(api.navigation.back).not.toHaveBeenCalled()
  })

  it('searches the whole stack from the row and from a list', async () => {
    const { api, emit } = await renderPanel(state(all, 3))
    act(() => emit.stackCommand('focus-tree'))
    press('Home')
    press('ArrowDown')
    press('5')
    await act(async () => {})
    const box = overlay().getByRole('combobox')
    expect(box.ownerDocument.activeElement).toBe(box)
    expect(branches()).toBeNull()
    // The way to the current page stays in view.
    expect(crumbs()).toHaveLength(3)
    expect(overlay().getAllByRole('option')).toHaveLength(1)
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(api.stacks.goToNode).toHaveBeenCalledWith(5)
    expect(focused()).toBe('3')
  })

  it('draws the search over the page, as wide as in the list, and closes it like a menu', async () => {
    const { api, emit } = await renderPanel(state(all, 3))
    const glass = screen.getByRole('button', { name: 'Search page history' })
    const open = async () => {
      fireEvent.click(glass)
      await act(async () => {})
      return overlays.at(-1)!
    }
    let view = await open()
    expect(window.open).toHaveBeenCalledWith('about:blank', 'stack-search')
    expect(api.stacks.placeSearch).toHaveBeenLastCalledWith(
      expect.objectContaining({ y: 0, width: 267 + 48 }),
    )
    const placed = api.stacks.placeSearch.mock.calls.length
    fireEvent.change(overlay().getByRole('combobox'), { target: { value: 'page' } })
    await act(async () => {})
    expect(overlay().getAllByRole('option')).toHaveLength(5)
    // It grows with what it finds.
    expect(api.stacks.placeSearch.mock.calls.length).toBeGreaterThan(placed)
    // Escape, its button, its shadow, the rest of the window, Ctrl+B and the page close it.
    fireEvent.keyDown(overlay().getByRole('combobox'), { key: 'Escape' })
    expect(view.isConnected).toBe(false)
    expect(api.prompt.focusPage).toHaveBeenCalledOnce()
    view = await open()
    fireEvent.click(glass)
    expect(view.isConnected).toBe(false)
    view = await open()
    fireEvent.pointerDown(view.contentDocument!.body)
    expect(view.isConnected).toBe(false)
    view = await open()
    fireEvent.pointerDown(document.body)
    expect(view.isConnected).toBe(false)
    view = await open()
    act(() => emit.stackCommand('toggle-panel'))
    expect(view.isConnected).toBe(false)
    act(() => emit.stackCommand('toggle-panel'))
    view = await open()
    const handover = () => act(() => new Promise((resolve) => setTimeout(resolve, 150)))
    // A press of the button takes the keyboard before its click.
    fireEvent.blur(view.contentWindow!)
    fireEvent.pointerDown(glass)
    await handover()
    expect(view.isConnected).toBe(true)
    fireEvent.blur(view.contentWindow!)
    await handover()
    expect(view.isConnected).toBe(false)
  })

  it('has the current page’s sound and ×, which is off while the assistant runs', async () => {
    const { api, emit } = await renderPanel(state(all, 3))
    fireEvent.click(screen.getByRole('button', { name: 'Mute Page 3' }))
    expect(api.stacks.setMuted).toHaveBeenCalledWith('s1', true)
    const close = screen.getByRole('button', { name: 'Close Page 3' }) as HTMLButtonElement
    expect(close.title).toBe('Close page (Ctrl+W)')
    act(() => emit.state({ ...idleState, status: 'running' }))
    expect(close.disabled).toBe(true)
    act(() => emit.state(idleState))
    fireEvent.click(close)
    expect(api.stacks.closeNode).toHaveBeenCalledWith(3)
    expect(api.stacks.goToNode).not.toHaveBeenCalled()
  })

  it('shows closed pages go one after another and offers Undo', async () => {
    const { api, emit } = await renderPanel(state(all, 2))
    vi.useFakeTimers()
    fireEvent.click(screen.getByRole('button', { name: 'Close Page 2' }))
    const closed = { id: 7, title: 'Page 2', children: 1 }
    act(() => emit.stacks({ ...state([row(1, 0), row(4, 1), row(5, 2)], 1), closed }))
    const leaving = [...document.querySelectorAll<HTMLElement>('.crumb-step.leaving')]
    expect(leaving.map((step) => step.textContent)).toEqual(['Page 2', 'Page 3'])
    act(() => vi.advanceTimersByTime(2000))
    expect(crumbs()).toEqual(['Page 1*', 'Page 4', 'Page 5'])
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(api.stacks.undoClose).toHaveBeenCalledWith(7)
  })
})
