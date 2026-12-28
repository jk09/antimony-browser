// @vitest-environment jsdom
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeApi, idleState } from '../../../app/renderer/fake-api'
import type { StackRow, StacksState } from '../ipc'
import { DEFAULT_COLUMN_WIDTH, RENAME_CLICK_MS, StackColumns } from './StackColumns'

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
  render(<StackColumns />)
  await act(async () => {})
  return fake
}

const items = () =>
  within(screen.getByRole('tree', { name: 'Navigation stack' }))
    .getAllByRole('treeitem')
    .map((item) => `${item.getAttribute('aria-level')}:${item.textContent!.replace(/×$/, '')}`)

describe('StackColumns', () => {
  it('shows the System stack like any other, without rename, look, move, reload or Ctrl+T', async () => {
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
    const item = screen.getByRole('button', { name: /^system/ })
    expect(screen.queryByRole('button', { name: 'Rename system' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Colour and icon of system' })).toBeNull()
    expect(item.closest('li')!.draggable).toBe(false)
    fireEvent.keyDown(item, { key: 'F2' })
    expect(screen.queryByRole('textbox', { name: 'New name for system' })).toBeNull()
    fireEvent.keyDown(item, { key: 'ArrowDown', altKey: true })
    // The first own stack is already at the top; the second moves to main's position 0.
    fireEvent.keyDown(screen.getByRole('button', { name: /^page-1/ }), {
      key: 'ArrowUp',
      altKey: true,
    })
    expect(api.stacks.move).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByRole('button', { name: new RegExp(`^${web.stacks[1]!.name}`) }), {
      key: 'ArrowUp',
      altKey: true,
    })
    expect(api.stacks.move).toHaveBeenCalledWith(web.stacks[1]!.id, 0)

    act(() => emit.stackCommand('reload'))
    expect(api.navigation.reload).not.toHaveBeenCalled()
    act(() => emit.stackCommand('new-page'))
    expect(api.stacks.create).toHaveBeenCalled()
    act(() => emit.stackCommand('close-page'))
    expect(api.stacks.closeNode).toHaveBeenCalledWith(1)
    fireEvent.click(screen.getByRole('button', { name: /^page-1/ }), { detail: 0 })
    expect(api.stacks.switch).toHaveBeenCalledWith('s1')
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

  it('resizes the stack list with the arrow keys on its edge', async () => {
    await renderHeader(state([row(1, 0)], 1))
    const edge = screen.getByRole('separator', { name: 'Resize stack list' })
    fireEvent.keyDown(edge, { key: 'ArrowRight' })
    expect(screen.getByRole('region', { name: 'All stacks' }).style.width).toBe(
      `${DEFAULT_COLUMN_WIDTH + 16}px`,
    )
  })

  it('lists, switches, creates and closes stacks; not while the assistant runs', async () => {
    const { api, emit } = await renderHeader(state([row(1, 0)], 1))
    const list = screen.getByRole('region', { name: 'All stacks' })
    fireEvent.click(within(list).getByRole('button', { name: /^docs/ }))
    expect(api.stacks.switch).toHaveBeenCalledWith('s2')

    fireEvent.click(screen.getByRole('button', { name: 'Close docs' }))
    expect(api.stacks.close).toHaveBeenCalledWith('s2')
    fireEvent.click(screen.getByRole('button', { name: 'New stack' }))
    expect(api.stacks.create).toHaveBeenCalled()

    act(() => emit.state({ ...idleState, status: 'running' }))
    const docs = screen.getByRole('button', { name: /^docs/ }) as HTMLButtonElement
    expect(docs.disabled).toBe(true)
    expect(docs.title).toBe('Stop the assistant first to switch stacks')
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

  it('cycles through stacks with Ctrl+Tab, most recent first, and switches on release', async () => {
    const three: StacksState = {
      ...state([row(1, 0)], 1),
      stacks: [
        {
          id: 's1',
          name: 'page-1',
          rootTitle: 'Page 1',
          pages: 1,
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
        {
          id: 's3',
          name: 'news',
          rootTitle: 'News',
          pages: 1,
          audio: null,
          color: 'blue',
          icon: 'star',
        },
      ],
      recent: ['s1', 's2', 's3'],
    }
    const { api, emit } = await renderHeader(three)
    const highlighted = () =>
      within(screen.getByRole('region', { name: 'All stacks' }))
        .getAllByRole('listitem')
        .filter((item) => item.getAttribute('aria-selected') === 'true')
        .map((item) => item.textContent)

    // One Ctrl+Tab: the previous stack; focus stays where it is.
    act(() => emit.stackCommand('cycle-next'))
    expect(document.activeElement).toBe(document.body)
    expect(highlighted()).toEqual([expect.stringContaining('docs')])
    act(() => emit.stackCommand('cycle-end'))
    expect(api.stacks.switch).toHaveBeenLastCalledWith('s2')

    // Tab, Tab wraps to the current one; Shift+Tab goes back to the oldest.
    act(() => emit.stackCommand('cycle-next'))
    act(() => emit.stackCommand('cycle-next'))
    expect(highlighted()).toEqual([expect.stringContaining('news')])
    act(() => emit.stackCommand('cycle-next'))
    expect(highlighted()).toEqual([expect.stringContaining('page-1')])
    act(() => emit.stackCommand('cycle-previous'))
    expect(highlighted()).toEqual([expect.stringContaining('news')])
    act(() => emit.stackCommand('cycle-end'))
    expect(api.stacks.switch).toHaveBeenLastCalledWith('s3')

    // Ctrl+Shift+Tab starts at the oldest; Escape cancels.
    act(() => emit.stackCommand('cycle-previous'))
    expect(highlighted()).toEqual([expect.stringContaining('news')])
    act(() => emit.stackCommand('cycle-cancel'))
    act(() => emit.stackCommand('cycle-end'))
    expect(api.stacks.switch).toHaveBeenCalledTimes(2)

    // Not while the assistant runs.
    act(() => emit.state({ ...idleState, status: 'running' }))
    act(() => emit.stackCommand('cycle-next'))
    act(() => emit.stackCommand('cycle-end'))
    expect(api.stacks.switch).toHaveBeenCalledTimes(2)
  })

  it('searches the stack list; finds stacks and pages of any stack', async () => {
    const three: StacksState = {
      ...state([row(1, 0)], 1),
      stacks: [
        {
          id: 's1',
          name: 'page-1',
          rootTitle: 'Page 1',
          pages: 1,
          audio: null,
          color: 'blue',
          icon: 'star',
        },
        {
          id: 's2',
          name: 'docs',
          rootTitle: 'Docs',
          pages: 2,
          audio: null,
          color: 'blue',
          icon: 'star',
        },
        {
          id: 's3',
          name: 'news',
          rootTitle: 'Tempest news',
          pages: 1,
          audio: null,
          color: 'blue',
          icon: 'star',
        },
      ],
      recent: ['s1', 's2', 's3'],
    }
    const page = (id: number, title: string, ref: string) => ({
      id,
      url: `https://site.example/${ref}`,
      title,
      depth: 0,
      last: true,
      ref,
    })
    const fake = fakeApi({
      stacks: three,
      stackPages: [
        {
          id: 's1',
          name: 'page-1',
          rootTitle: 'Page 1',
          rows: [page(1, 'Page 1', 'p1')],
          activeId: 1,
        },
        {
          id: 's2',
          name: 'docs',
          rootTitle: 'Docs',
          rows: [page(1, 'Docs', 'docs'), page(2, 'Tempest manual', 'manual')],
          activeId: 1,
        },
        {
          id: 's3',
          name: 'news',
          rootTitle: 'Tempest news',
          rows: [page(1, 'Tempest news', 'tn')],
          activeId: 1,
        },
      ],
    })
    render(<StackColumns />)
    await act(async () => {})
    const box = screen.getByRole('combobox', {
      name: 'Search stacks and pages',
    }) as HTMLInputElement
    act(() => box.focus())
    await act(async () => {})
    expect(fake.api.stacks.pages).toHaveBeenCalled()

    fireEvent.change(box, { target: { value: 'tempest' } })
    const list = screen.getByRole('region', { name: 'All stacks' })
    const options = () =>
      within(list)
        .getAllByRole('listitem')
        .map((item) => `${item.getAttribute('aria-selected')}:${item.textContent}`)
    expect(options()).toEqual([
      'true:news1 page · Tempest news✎×',
      'false:Tempest manualdocs · https://site.example/manual',
      'false:Tempest newsnews · https://site.example/tn',
    ])
    expect(within(list).getAllByText(/tempest/i, { selector: 'mark' }).length).toBeGreaterThan(0)

    // Arrows move the selection; Enter on a page opens it in its stack.
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(box.getAttribute('aria-activedescendant')).toBe(
      within(list).getAllByRole('listitem')[1]!.id,
    )
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(fake.api.stacks.openPage).toHaveBeenCalledWith('s2', 2)

    expect(box.value).toBe('')

    // Enter on a stack switches and clears the search; with nothing typed it does nothing.
    fireEvent.change(box, { target: { value: 'doc' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(fake.api.stacks.switch).toHaveBeenCalledWith('s2')
    expect(box.value).toBe('')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(fake.api.stacks.switch).toHaveBeenCalledTimes(1)

    // Escape clears the search first, then returns to the page.
    fireEvent.change(box, { target: { value: 'zzz' } })
    expect(screen.getByText('No matching stacks or pages')).toBeTruthy()
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(box.value).toBe('')
    expect(fake.api.prompt.focusPage).not.toHaveBeenCalled()
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(fake.api.prompt.focusPage).toHaveBeenCalledOnce()

    // ↓ goes to the current stack in the list, ↑ and ↓ walk it.
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(document.activeElement?.textContent).toContain('page-1')
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(document.activeElement?.textContent).toContain('docs')
  })

  it('shows sound indicators that mute or unmute a stack without switching', async () => {
    const { api } = await renderHeader({
      ...state([row(1, 0)], 1),
      stacks: [
        {
          id: 's1',
          name: 'page-1',
          rootTitle: 'Page 1',
          pages: 1,
          audio: 'playing',
          color: 'blue',
          icon: 'star',
        },
        {
          id: 's2',
          name: 'docs',
          rootTitle: 'Docs',
          pages: 1,
          audio: 'muted',
          color: 'blue',
          icon: 'star',
        },
        {
          id: 's3',
          name: 'news',
          rootTitle: 'News',
          pages: 1,
          audio: null,
          color: 'blue',
          icon: 'star',
        },
      ],
      recent: ['s1', 's2', 's3'],
    })
    const list = screen.getByRole('region', { name: 'All stacks' })
    fireEvent.click(within(list).getByRole('button', { name: 'Mute page-1' }))
    expect(api.stacks.setMuted).toHaveBeenLastCalledWith('s1', true)
    expect(within(list).queryByRole('button', { name: /mute news/i })).toBeNull()
    const unmute = within(list).getByRole('button', { name: 'Unmute docs' })
    expect(unmute.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(unmute)
    expect(api.stacks.setMuted).toHaveBeenLastCalledWith('s2', false)
    expect(api.stacks.switch).not.toHaveBeenCalled()
    expect(screen.getByRole('region', { name: 'All stacks' })).toBeTruthy()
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

  it('lists stacks in their order but cycles them most recent first', async () => {
    const ordered: StacksState = {
      ...state([row(1, 0)], 1),
      stacks: [
        {
          id: 's3',
          name: 'news',
          rootTitle: 'News',
          pages: 1,
          audio: null,
          color: 'blue',
          icon: 'star',
        },
        {
          id: 's1',
          name: 'page-1',
          rootTitle: 'Page 1',
          pages: 1,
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
      recent: ['s1', 's2', 's3'],
    }
    const { api, emit } = await renderHeader(ordered)
    await act(async () => {})
    const names = within(screen.getByRole('region', { name: 'All stacks' }))
      .getAllByRole('listitem')
      .map((item) => item.querySelector('.stack-list-name')!.textContent)
    expect(names).toEqual(['news', 'page-1', 'docs'])
    // One Ctrl+Tab goes to the previously used stack, not the next one in the list.
    act(() => emit.stackCommand('cycle-next'))
    act(() => emit.stackCommand('cycle-end'))
    expect(api.stacks.switch).toHaveBeenLastCalledWith('s2')
  })

  it('reorders stacks by drag-and-drop and Alt+arrows, not while filtered', async () => {
    const ordered: StacksState = {
      ...state([row(1, 0)], 1),
      stacks: [
        {
          id: 's1',
          name: 'page-1',
          rootTitle: 'Page 1',
          pages: 1,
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
        {
          id: 's3',
          name: 'news',
          rootTitle: 'News',
          pages: 1,
          audio: null,
          color: 'blue',
          icon: 'star',
        },
      ],
      recent: ['s1', 's2', 's3'],
    }
    const { api } = await renderHeader(ordered)
    await act(async () => {})
    const rows = () =>
      within(screen.getByRole('region', { name: 'All stacks' })).getAllByRole('listitem')
    // Each row is 20 px high: the upper half drops above it, the lower half below.
    rows().forEach((item, n) => {
      item.getBoundingClientRect = () =>
        ({ top: n * 20, height: 20, bottom: n * 20 + 20 }) as DOMRect
    })
    const [first, , last] = rows()
    expect(first!.getAttribute('draggable')).toBe('true')
    // jsdom has no DragEvent: the pointer position is set on the event by hand.
    const dragOver = (item: HTMLElement, clientY: number) => {
      const event = createEvent.dragOver(item, { dataTransfer: { dropEffect: '' } })
      Object.defineProperty(event, 'clientY', { value: clientY })
      fireEvent(item, event)
    }

    // Drag news (3rd) above page-1 (1st).
    fireEvent.dragStart(last!, { dataTransfer: { setData: () => {}, effectAllowed: '' } })
    dragOver(first!, 5)
    expect(first!.className).toContain('drop-before')
    fireEvent.drop(first!, { dataTransfer: {} })
    expect(api.stacks.move).toHaveBeenLastCalledWith('s3', 0)

    // Drag page-1 below news: index 2 (last); dropping where it already is moves nothing.
    fireEvent.dragStart(first!, { dataTransfer: { setData: () => {}, effectAllowed: '' } })
    dragOver(last!, 55)
    expect(last!.className).toContain('drop-after')
    fireEvent.drop(last!, { dataTransfer: {} })
    expect(api.stacks.move).toHaveBeenLastCalledWith('s1', 2)
    fireEvent.dragStart(first!, { dataTransfer: { setData: () => {}, effectAllowed: '' } })
    dragOver(first!, 15)
    fireEvent.drop(first!, { dataTransfer: {} })
    expect(api.stacks.move).toHaveBeenCalledTimes(2)

    // Alt+↓ on a focused row moves it one place; Alt+↑ on the first does nothing.
    const docs = within(rows()[1]!).getByRole('button', { name: /^docs/ })
    fireEvent.keyDown(docs, { key: 'ArrowDown', altKey: true })
    expect(api.stacks.move).toHaveBeenLastCalledWith('s2', 2)
    fireEvent.keyDown(within(first!).getByRole('button', { name: /^page-1/ }), {
      key: 'ArrowUp',
      altKey: true,
    })
    expect(api.stacks.move).toHaveBeenCalledTimes(3)

    // A filtered list can't be reordered.
    fireEvent.change(screen.getByRole('combobox', { name: 'Search stacks and pages' }), {
      target: { value: 'doc' },
    })
    expect(rows()[0]!.getAttribute('draggable')).toBe('false')
  })

  it('renames a stack by double-click or F2, previewing the name it will get', async () => {
    const { api } = await renderHeader(state([row(1, 0)], 1))
    await act(async () => {})
    const list = screen.getByRole('region', { name: 'All stacks' })
    const docs = within(list).getByRole('button', { name: /^docs/ })
    expect(docs.title).toContain('Double-click or F2 to rename')

    // Double-click: a field with the name selected; the note shows the slug and -2 when taken.
    fireEvent.doubleClick(docs)
    const field = within(list).getByRole('textbox', {
      name: 'New name for docs',
    }) as HTMLInputElement
    expect(document.activeElement).toBe(field)
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 4])
    fireEvent.change(field, { target: { value: 'Page 1' } })
    expect(within(list).getByText('Enter: page-1-2 · Escape: cancel')).toBeTruthy()
    fireEvent.change(field, { target: { value: '!!' } })
    expect(within(list).getByText('Use letters or digits · Escape: cancel')).toBeTruthy()
    // Nothing usable: Enter only ends the edit.
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(api.stacks.rename).not.toHaveBeenCalled()

    // F2, a new name, Enter: renamed; focus goes back to the row.
    fireEvent.keyDown(within(list).getByRole('button', { name: /^docs/ }), { key: 'F2' })
    const again = within(list).getByRole('textbox', { name: 'New name for docs' })
    fireEvent.change(again, { target: { value: 'My Work' } })
    fireEvent.keyDown(again, { key: 'Enter' })
    expect(api.stacks.rename).toHaveBeenCalledWith('s2', 'My Work')
    expect(document.activeElement).toBe(within(list).getByRole('button', { name: /^docs/ }))
    // The list stays open while renaming; Escape cancels without renaming.
    fireEvent.keyDown(within(list).getByRole('button', { name: /^docs/ }), { key: 'F2' })
    fireEvent.keyDown(within(list).getByRole('textbox', { name: /New name/ }), { key: 'Escape' })
    expect(api.stacks.rename).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('region', { name: 'All stacks' })).toBeTruthy()
  })

  it('renames from the pencil button, without switching; not while the assistant runs', async () => {
    const { api, emit } = await renderHeader(state([row(1, 0)], 1))
    await act(async () => {})
    const list = screen.getByRole('region', { name: 'All stacks' })
    fireEvent.click(within(list).getByRole('button', { name: 'Rename docs' }))
    const field = within(list).getByRole('textbox', { name: 'New name for docs' })
    // The pencil gives way to the field while renaming.
    expect(within(list).queryByRole('button', { name: 'Rename docs' })).toBeNull()
    fireEvent.change(field, { target: { value: 'Reading' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(api.stacks.rename).toHaveBeenCalledWith('s2', 'Reading')
    expect(api.stacks.switch).not.toHaveBeenCalled()

    act(() => emit.state({ ...idleState, status: 'running' }))
    const pencil = within(list).getByRole('button', { name: 'Rename docs' }) as HTMLButtonElement
    expect(pencil.disabled).toBe(true)
  })

  it('switches after a single mouse click, but not when a double-click renames', async () => {
    vi.useFakeTimers()
    try {
      const { api } = await renderHeader(state([row(1, 0)], 1))
      await act(async () => {})
      const docs = () =>
        within(screen.getByRole('region', { name: 'All stacks' })).getByRole('button', {
          name: /^docs/,
        })
      fireEvent.click(docs(), { detail: 1 })
      expect(api.stacks.switch).not.toHaveBeenCalled()
      fireEvent.click(docs(), { detail: 2 })
      fireEvent.doubleClick(docs())
      act(() => vi.advanceTimersByTime(RENAME_CLICK_MS))
      expect(api.stacks.switch).not.toHaveBeenCalled()
      fireEvent.keyDown(screen.getByRole('textbox', { name: /New name/ }), { key: 'Escape' })
      fireEvent.click(docs(), { detail: 1 })
      act(() => vi.advanceTimersByTime(RENAME_CLICK_MS))
      expect(api.stacks.switch).toHaveBeenCalledWith('s2')
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not cycle with a single stack', async () => {
    const { api, emit } = await renderHeader({
      ...state([row(1, 0)], 1),
      stacks: [
        {
          id: 's1',
          name: 'page-1',
          rootTitle: 'Page 1',
          pages: 1,
          audio: null,
          color: 'blue',
          icon: 'star',
        },
      ],
      recent: ['s1'],
    })
    act(() => emit.stackCommand('cycle-next'))
    act(() => emit.stackCommand('cycle-end'))
    expect(api.stacks.switch).not.toHaveBeenCalled()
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

  it('finds a stack by its @name and drags it as one', async () => {
    await renderHeader(state([row(1, 0)], 1))
    const list = screen.getByRole('region', { name: 'All stacks' })
    fireEvent.change(within(list).getByRole('combobox'), { target: { value: '@docs' } })
    expect(within(list).getByRole('button', { name: /^docs/ })).toBeTruthy()
    expect(within(list).queryByRole('button', { name: /^page-1/ })).toBeNull()
    fireEvent.change(within(list).getByRole('combobox'), { target: { value: '' } })
    const setData = vi.fn()
    fireEvent.dragStart(within(list).getByRole('button', { name: /^docs/ }).closest('li')!, {
      dataTransfer: { setData },
    })
    expect(setData).toHaveBeenCalledWith('text/plain', '@docs')
  })

  it('shows each stack’s colour and icon and changes them from the badge', async () => {
    const { api } = await renderHeader({
      ...state([row(1, 0)], 1),
      stacks: [
        {
          id: 's1',
          name: 'page-1',
          rootTitle: 'Page 1',
          pages: 1,
          audio: null,
          color: 'teal',
          icon: 'cup',
        },
      ],
    })
    const badge = screen.getByRole('button', { name: 'Colour and icon of page-1' })
    expect(badge.querySelector('.stack-badge')!.getAttribute('data-color')).toBe('teal')
    expect(badge.querySelector('.stack-badge')!.getAttribute('data-icon')).toBe('cup')

    fireEvent.click(badge)
    const picker = screen.getByRole('dialog', { name: 'Colour and icon of page-1' })
    expect((within(picker).getByRole('radio', { name: 'teal' }) as HTMLInputElement).checked).toBe(
      true,
    )
    fireEvent.click(within(picker).getByRole('radio', { name: 'red' }))
    expect(api.stacks.setLook).toHaveBeenLastCalledWith('s1', { color: 'red', icon: 'cup' })
    fireEvent.click(within(picker).getByRole('radio', { name: 'book' }))
    expect(api.stacks.setLook).toHaveBeenLastCalledWith('s1', { color: 'teal', icon: 'book' })
    expect(api.stacks.switch).not.toHaveBeenCalled()

    // Escape closes it and returns to the row; a press elsewhere or on the badge closes it too.
    fireEvent.keyDown(picker, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^page-1/ }))
    fireEvent.click(badge)
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(badge)
    fireEvent.click(badge)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
