// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi, idleState } from '../../../app/renderer/fake-api'
import type { StackRow, StacksState } from '../ipc'
import { TabList } from './TabList'

afterEach(cleanup)

const row = (id: number, depth: number, last = true): StackRow => ({
  id,
  url: `https://site.example/${id}`,
  title: `Page ${id}`,
  depth,
  last,
})

const state = (rows: StackRow[], activeId: number): StacksState => ({
  current: { id: 's1', name: 'page-1', rows, activeId },
  stacks: [
    {
      id: 's1',
      name: 'page-1',
      rootTitle: 'Page 1',
      pages: rows.length,
      audio: null,
      color: 'blue',
      icon: 'star',
    },
    {
      id: 's2',
      name: 'docs',
      rootTitle: 'Docs',
      pages: 1,
      audio: null,
      color: 'blue',
      icon: 'star',
    },
  ],
  recent: ['s1', 's2'],
})

async function renderHeader(stacks: StacksState) {
  const fake = fakeApi({ stacks })
  render(<TabList />)
  await act(async () => {})
  return fake
}

const items = () =>
  within(screen.getByRole('tree', { name: 'Navigation stack' }))
    .getAllByRole('treeitem')
    .map((item) => `${item.getAttribute('aria-level')}:${item.textContent!.replace(/×$/, '')}`)

describe('TabList', () => {
  it('shows the System stack like any other, without reload or Ctrl+T', async () => {
    const web = state([row(1, 0)], 1)
    const own = { id: 1, url: '/history', title: 'History', depth: 0, last: true }
    const { api, emit } = await renderHeader({
      current: { id: 'system', name: 'system', rows: [own], activeId: 1 },
      stacks: [
        {
          id: 'system',
          name: 'system',
          rootTitle: 'Antimony’s own pages',
          pages: 1,
          audio: null,
          color: 'blue',
          icon: 'case',
          system: true,
        },
        ...web.stacks,
      ],
      recent: ['system', ...web.recent],
    })
    expect(items()).toEqual(['1:History'])
    expect(screen.getByRole('button', { name: /^system/ }).title).toBe('All stacks (Ctrl+Tab)')

    act(() => emit.stackCommand('reload'))
    expect(api.navigation.reload).not.toHaveBeenCalled()
    act(() => emit.stackCommand('new-page'))
    expect(api.stacks.create).toHaveBeenCalled()
    act(() => emit.stackCommand('close-page'))
    expect(api.stacks.closeNode).toHaveBeenCalledWith(1)
  })

  it('shows the stack as a tree with only the active page highlighted', async () => {
    // A → B → C, then C′ from B (C′ active).
    await renderHeader(state([row(1, 0), row(2, 1), row(3, 2, false), row(4, 2)], 4))
    expect(screen.getByRole('button', { name: /^page-1/ })).toBeTruthy()
    expect(items()).toEqual(['1:Page 1', '2:Page 2', '3:Page 3', '3:Page 4'])
    const current = screen.getAllByRole('treeitem').filter((item) => item.ariaCurrent === 'page')
    expect(current.map((item) => item.getAttribute('aria-level'))).toEqual(['3'])
  })

  it('goes to a clicked page and moves focus with the arrow keys', async () => {
    const { api } = await renderHeader(state([row(1, 0), row(2, 1), row(3, 2)], 3))
    fireEvent.click(screen.getByText('Page 1'))
    expect(api.stacks.goToNode).toHaveBeenCalledWith(1)
    fireEvent.click(screen.getByText('Page 3'))
    expect(api.stacks.goToNode).toHaveBeenCalledTimes(1)
    const [first, second] = screen.getAllByRole('treeitem')
    first!.focus()
    fireEvent.keyDown(first!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(second)
    fireEvent.keyDown(second!, { key: 'Enter' })
    expect(api.stacks.goToNode).toHaveBeenLastCalledWith(2)
  })

  it('names the current stack on a button that opens the overview; not while the assistant runs', async () => {
    const { api, emit } = await renderHeader(state([row(1, 0)], 1))
    const switcher = screen.getByRole('button', { name: /^page-1/ }) as HTMLButtonElement
    expect(switcher.textContent).toBe('page-12 stacks')
    fireEvent.click(switcher)
    expect(api.stacks.requestOverview).toHaveBeenCalledOnce()
    act(() => emit.state({ ...idleState, status: 'running' }))
    expect(switcher.disabled).toBe(true)
    expect(switcher.title).toBe('Stop the assistant first to switch stacks')
  })

  it('has a sound button for each other stack that plays or is muted', async () => {
    const stacks = state([row(1, 0)], 1)
    stacks.stacks[1]!.audio = 'playing'
    const { api } = await renderHeader(stacks)
    fireEvent.click(screen.getByRole('button', { name: 'Mute docs' }))
    expect(api.stacks.setMuted).toHaveBeenCalledWith('s2', true)
  })

  it('lists every page of a long stack', async () => {
    const rows = Array.from({ length: 400 }, (_, i) => row(i + 1, i))
    await renderHeader(state(rows, 400))
    expect(screen.getAllByRole('treeitem')).toHaveLength(400)
  })

  it('joins the pages with guide lines: straight on for a run of links, aside for a branch', async () => {
    // A → B → C, then D from A.
    await renderHeader(state([row(1, 0), row(2, 1, false), row(3, 2), row(4, 1)], 4))
    const drawn = screen
      .getAllByRole('treeitem')
      .map((item) =>
        Array.from(item.querySelectorAll<HTMLElement>('.stack-guide, .stack-dot')).map(
          (line) => `${line.className.replace(/stack-(guide )?/, '')}@${line.style.left}`,
        ),
      )
    expect(drawn).toEqual([
      ['down@6px', 'dot@6px'],
      ['guide@6px', 'branch@6px', 'down@18px', 'dot@18px'],
      ['guide@6px', 'up@18px', 'dot@18px'],
      ['up@6px', 'dot@6px'],
    ])
  })

  it('reloads and opens a new stack from the buttons and the shortcuts, with hints', async () => {
    const { api, emit } = await renderHeader(state([row(1, 0), row(2, 1)], 2))
    const reload = screen.getByRole('button', { name: 'Reload page' })
    const create = screen.getByRole('button', { name: 'New stack' })
    expect(reload.title).toBe('Reload page (Ctrl+R)')
    expect(reload.getAttribute('aria-keyshortcuts')).toBe('Control+R')
    expect(create.title).toBe('New stack (Ctrl+N)')
    fireEvent.click(reload)
    expect(api.navigation.reload).toHaveBeenCalledTimes(1)
    fireEvent.click(create)
    expect(api.stacks.create).toHaveBeenCalledTimes(1)
    act(() => emit.stackCommand('reload'))
    act(() => emit.stackCommand('new'))
    expect(api.navigation.reload).toHaveBeenCalledTimes(2)
    expect(api.stacks.create).toHaveBeenCalledTimes(2)
  })

  it('adds the home page to the current stack with Ctrl+T, or starts a stack when there is none', async () => {
    const { api, emit } = await renderHeader(state([row(1, 0), row(2, 1)], 2))
    // No home page: nothing to add.
    act(() => emit.stackCommand('new-page'))
    await act(async () => {})
    expect(api.navigation.go).not.toHaveBeenCalled()
    expect(api.stacks.create).not.toHaveBeenCalled()

    await api.stacks.setHome('https://home.example/')
    act(() => emit.stackCommand('new-page'))
    await act(async () => {})
    expect(api.navigation.go).toHaveBeenCalledWith('https://home.example/')
    expect(api.stacks.create).not.toHaveBeenCalled()

    // The assistant is running: nothing.
    act(() => emit.state({ ...idleState, status: 'running' }))
    act(() => emit.stackCommand('new-page'))
    await act(async () => {})
    expect(api.navigation.go).toHaveBeenCalledTimes(1)
  })

  it('starts a stack with Ctrl+T when the current stack has no page', async () => {
    const { api, emit } = await renderHeader({ ...state([], 0), current: null })
    act(() => emit.stackCommand('new-page'))
    expect(api.stacks.create).toHaveBeenCalledTimes(1)
    expect(api.navigation.go).not.toHaveBeenCalled()
  })

  it('closes a page from its × or Delete, and the active one with the shortcut', async () => {
    const { api, emit } = await renderHeader(state([row(1, 0), row(2, 1), row(3, 1)], 3))
    const active = screen.getByRole('button', { name: 'Close Page 3' })
    expect(active.title).toBe('Close page (Ctrl+W)')
    expect(screen.getByRole('button', { name: 'Close Page 2' }).title).toBe('Close page')
    fireEvent.click(screen.getByRole('button', { name: 'Close Page 2' }))
    expect(api.stacks.closeNode).toHaveBeenLastCalledWith(2)
    expect(api.stacks.goToNode).not.toHaveBeenCalled()
    fireEvent.keyDown(active, { key: 'Enter' })
    expect(api.stacks.goToNode).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getAllByRole('treeitem')[0]!, { key: 'Delete' })
    expect(api.stacks.closeNode).toHaveBeenLastCalledWith(1)
    act(() => emit.stackCommand('close-page'))
    expect(api.stacks.closeNode).toHaveBeenLastCalledWith(3)
  })

  it('neither closes pages nor opens stacks while the assistant runs; reload still works', async () => {
    const { api, emit } = await renderHeader(state([row(1, 0), row(2, 1)], 2))
    act(() => emit.state({ ...idleState, status: 'running' }))
    expect((screen.getByRole('button', { name: 'New stack' }) as HTMLButtonElement).disabled).toBe(
      true,
    )
    expect(
      (screen.getByRole('button', { name: 'Close Page 2' }) as HTMLButtonElement).disabled,
    ).toBe(true)
    act(() => emit.stackCommand('new'))
    act(() => emit.stackCommand('close-page'))
    act(() => emit.stackCommand('reload'))
    expect(api.stacks.create).not.toHaveBeenCalled()
    expect(api.stacks.closeNode).not.toHaveBeenCalled()
    expect(api.navigation.reload).toHaveBeenCalledTimes(1)
  })

  it('shows the sound indicator on the active page, which mutes without navigating', async () => {
    const withAudio = (audio: 'playing' | 'muted' | null): StacksState => ({
      ...state([row(1, 0), row(2, 1), row(3, 1)], 2),
      stacks: [
        {
          id: 's1',
          name: 'page-1',
          rootTitle: 'Page 1',
          pages: 3,
          audio,
          color: 'blue',
          icon: 'star',
        },
        {
          id: 's2',
          name: 'docs',
          rootTitle: 'Docs',
          pages: 1,
          audio: 'playing',
          color: 'blue',
          icon: 'star',
        },
      ],
    })
    const { api, emit } = await renderHeader(withAudio('playing'))
    const tree = screen.getByRole('tree', { name: 'Navigation stack' })
    const buttons = () => within(tree).queryAllByRole('button', { name: /mute/i })
    expect(buttons().map((button) => button.getAttribute('aria-label'))).toEqual(['Mute Page 2'])
    fireEvent.click(buttons()[0]!)
    expect(api.stacks.setMuted).toHaveBeenLastCalledWith('s1', true)
    expect(api.stacks.goToNode).not.toHaveBeenCalled()

    act(() => emit.stacks(withAudio('muted')))
    expect(buttons().map((button) => button.getAttribute('aria-label'))).toEqual(['Unmute Page 2'])
    fireEvent.click(buttons()[0]!)
    expect(api.stacks.setMuted).toHaveBeenLastCalledWith('s1', false)

    act(() => emit.stacks(withAudio(null)))
    expect(buttons()).toEqual([])
  })

  it('shows empty columns without a stack', async () => {
    await renderHeader({ current: null, stacks: [], recent: [] })
    expect(screen.getByText('No pages yet')).toBeTruthy()
    expect(screen.queryByRole('listitem')).toBeNull()
    expect(screen.queryByRole('tree')).toBeNull()
  })

  describe('Ctrl+E and search', () => {
    const named = (id: number, depth: number, title: string, last = true): StackRow => ({
      ...row(id, depth, last),
      title,
    })
    const focused = () => document.activeElement?.getAttribute('data-row-id')
    const type = (key: string) => fireEvent.keyDown(document.activeElement!, { key })
    const box = () => screen.getByRole('combobox', { name: 'Search pages in this stack' })
    const results = () =>
      within(screen.getByRole('listbox', { name: 'Matching pages' }))
        .getAllByRole('option')
        .map((option) => option.textContent)
    const selected = () =>
      screen.getAllByRole('option').find((option) => option.ariaSelected === 'true')?.textContent
    const rowsOf = [
      named(1, 0, 'Home'),
      named(2, 1, 'Hotel deals', false),
      named(3, 1, 'News', false),
      named(4, 1, 'Hockey'),
    ]

    it('focuses the active row on Ctrl+E and returns to the page from the panel', async () => {
      const { api, emit } = await renderHeader(state(rowsOf, 3))
      act(() => emit.stackCommand('focus-tree'))
      expect(focused()).toBe('3')
      act(() => emit.stackCommand('focus-tree'))
      expect(api.prompt.focusPage).toHaveBeenCalledOnce()
    })

    it('finds pages by any words of the title or URL, with the matches marked', async () => {
      await renderHeader(state(rowsOf, 3))
      fireEvent.change(box(), { target: { value: 'ho' } })
      expect(screen.queryByRole('tree')).toBeNull()
      expect(results()).toEqual([
        'Homehttps://site.example/1',
        'Hotel dealshttps://site.example/2',
        'Hockeyhttps://site.example/4',
      ])
      expect(screen.getByText('3 matching pages')).toBeTruthy()
      fireEvent.change(box(), { target: { value: 'deals example/2' } })
      expect(results()).toEqual(['Hotel dealshttps://site.example/2'])
      expect(
        Array.from(screen.getByRole('option').querySelectorAll('mark')).map((m) => m.textContent),
      ).toEqual(['deals', 'example/2'])
      fireEvent.change(box(), { target: { value: 'zebra' } })
      expect(screen.getByText('No matching pages')).toBeTruthy()
    })

    it('moves the selection with the arrows and opens it with Enter or a click', async () => {
      const { api } = await renderHeader(state(rowsOf, 3))
      fireEvent.change(box(), { target: { value: 'ho' } })
      expect(selected()).toContain('Home')
      fireEvent.keyDown(box(), { key: 'ArrowUp' })
      expect(selected()).toContain('Hockey')
      fireEvent.keyDown(box(), { key: 'ArrowDown' })
      fireEvent.keyDown(box(), { key: 'ArrowDown' })
      expect(selected()).toContain('Hotel')
      expect(box().getAttribute('aria-activedescendant')).toMatch(/-2$/)
      fireEvent.keyDown(box(), { key: 'Enter' })
      expect(api.stacks.goToNode).toHaveBeenCalledWith(2)
      expect((box() as HTMLInputElement).value).toBe('')
      expect(focused()).toBe('3')
      fireEvent.change(box(), { target: { value: 'hock' } })
      fireEvent.click(screen.getByRole('option'))
      expect(api.stacks.goToNode).toHaveBeenLastCalledWith(4)
    })

    it('clears with Escape and returns to the active row', async () => {
      await renderHeader(state(rowsOf, 3))
      box().focus()
      fireEvent.change(box(), { target: { value: 'ho' } })
      fireEvent.keyDown(box(), { key: 'Escape' })
      expect((box() as HTMLInputElement).value).toBe('')
      expect(focused()).toBe('3')
      box().focus()
      fireEvent.keyDown(box(), { key: 'Escape' })
      expect(focused()).toBe('3')
    })

    it('moves typing in the tree into the search box; Space and Escape still work', async () => {
      const { api } = await renderHeader(state(rowsOf, 3))
      screen.getByText('Home').closest('li')!.focus()
      type(' ')
      expect(api.stacks.goToNode).toHaveBeenCalledWith(1)
      type('Escape')
      expect(api.prompt.focusPage).toHaveBeenCalledOnce()
      type('h')
      expect(document.activeElement).toBe(box())
      expect((box() as HTMLInputElement).value).toBe('h')
      expect(results()).toHaveLength(3)
    })

    it('searches the whole stack', async () => {
      const many = Array.from({ length: 80 }, (_, i) =>
        named(i + 1, i === 0 ? 0 : 1, `Page ${i + 1}`),
      )
      many[2] = named(3, 1, 'Zebra')
      await renderHeader(state(many, 1))
      screen.getByText('Page 1').closest('li')!.focus()
      type('z')
      expect(results()).toEqual(['Zebrahttps://site.example/3'])
    })
  })
})
