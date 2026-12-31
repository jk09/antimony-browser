// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeApi, idleState } from '../../../app/renderer/fake-api'
import type { StackRow, StacksState } from '../ipc'
import { TabList } from './TabList'
import { UNDO_MS } from './UndoClose'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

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
      letter: 'S',
    },
    {
      id: 's2',
      name: 'docs',
      rootTitle: 'Docs',
      pages: 1,
      audio: null,
      color: 'blue',
      letter: 'S',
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

const tree = () => within(screen.getByRole('tree', { name: 'Visited pages' }))
const items = () =>
  tree()
    .getAllByRole('treeitem')
    .map((item) => `${item.getAttribute('aria-level')}:${item.textContent!.replace(/×$/, '')}`)

describe('TabList', () => {
  it('opens the stack in a new window, by the button and the menu item', async () => {
    const { api, emit } = await renderHeader(state([row(1, 0)], 1))
    const button = screen.getByRole('button', { name: 'Open in a new window' })
    fireEvent.click(button)
    expect(api.stacks.openWindow).toHaveBeenLastCalledWith('s1')
    await act(async () => emit.stackCommand('open-window'))
    expect(api.stacks.openWindow).toHaveBeenCalledTimes(2)
    // The assistant works on the page shown here.
    await act(async () => emit.state({ ...idleState, status: 'running' }))
    expect((button as HTMLButtonElement).disabled).toBe(true)
    await act(async () => emit.stackCommand('open-window'))
    expect(api.stacks.openWindow).toHaveBeenCalledTimes(2)
  })

  it('has only the way back in a stack’s own window', async () => {
    const { api, emit } = fakeApi({ stacks: state([row(1, 0)], 1) })
    render(<TabList ownWindow />)
    await act(async () => {})
    expect(items()).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /^(New tab|Open in a new window)$/ })).toBeNull()
    await act(async () => emit.stackCommand('new'))
    expect(api.stacks.create).toHaveBeenCalledOnce()
    // Moving would stop the window's assistant.
    const back = screen.getByRole('button', { name: 'Move to the main window' })
    await act(async () => emit.state({ status: 'running', items: [], approval: null }))
    fireEvent.click(back)
    expect(api.stacks.toMainWindow).not.toHaveBeenCalled()
    await act(async () => emit.state({ status: 'idle', items: [], approval: null }))
    fireEvent.click(back)
    expect(api.stacks.toMainWindow).toHaveBeenCalledOnce()
  })

  it('shows the System stack like any other, without reload', async () => {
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
          letter: 'S',
          system: true,
        },
        ...web.stacks,
      ],
      recent: ['system', ...web.recent],
    })
    expect(items()).toEqual(['1:History'])
    // It can't be renamed.
    expect(document.querySelector('.stack-switcher')!.textContent).toBe('system')
    expect(document.querySelector('button.stack-switcher')).toBeNull()

    act(() => emit.stackCommand('reload'))
    expect(api.navigation.reload).not.toHaveBeenCalled()
    act(() => emit.stackCommand('new'))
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
    fireEvent.click(tree().getByText('Page 1'))
    expect(api.stacks.goToNode).toHaveBeenCalledWith(1)
    fireEvent.click(tree().getByText('Page 3'))
    expect(api.stacks.goToNode).toHaveBeenCalledTimes(1)
    const [first, second] = screen.getAllByRole('treeitem')
    first!.focus()
    fireEvent.keyDown(first!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(second)
    fireEvent.keyDown(second!, { key: 'Enter' })
    expect(api.stacks.goToNode).toHaveBeenLastCalledWith(2)
  })

  it('shows the current page only in the tree, highlighted, with its × and loading sign', async () => {
    const { api, emit } = await renderHeader(state([row(1, 0), row(2, 1), row(3, 2)], 2))
    expect(screen.getAllByText('Page 2')).toHaveLength(1)
    const active = () => [...document.querySelectorAll('.stack-row.active')]
    expect(active().map((item) => item.getAttribute('data-row-id'))).toEqual(['2'])
    expect(screen.queryByLabelText('Loading')).toBeNull()
    act(() =>
      emit.navigation({
        url: 'https://site.example/2',
        title: 'Page 2',
        loading: true,
        canGoBack: false,
        canGoForward: false,
        zoom: 1,
        covered: false,
      }),
    )
    expect(within(active()[0] as HTMLElement).getByLabelText('Loading')).toBeTruthy()
    fireEvent.click(tree().getByRole('button', { name: 'Close Page 2' }))
    expect(api.stacks.closeNode).toHaveBeenCalledWith(2)
    expect(api.stacks.goToNode).not.toHaveBeenCalled()
  })

  it('walks the tree back, forward, to the root and the leaf, and says so under it', async () => {
    // 1 → 2 → 3 (current), 1 → 4 → 5
    const all = [row(1, 0), row(2, 1, false), row(3, 2), row(4, 1), row(5, 2)]
    const { api, emit } = await renderHeader(state(all, 3))
    const press = (key: string, extra = {}) => {
      fireEvent.keyDown(document.activeElement!, { key, ...extra })
      return document.activeElement?.getAttribute('data-row-id')
    }
    act(() => emit.stackCommand('focus-tree'))
    expect(press('ArrowLeft')).toBe('2')
    expect(press('Home')).toBe('1')
    // Forward returns the way it came, though 4 was opened later.
    expect(press('ArrowRight')).toBe('2')
    expect(press('End')).toBe('3')
    expect(press('ArrowRight')).toBe('3')
    // On another branch, that one is the way.
    expect(press('ArrowDown')).toBe('4')
    expect(press('ArrowLeft')).toBe('1')
    expect(press('End')).toBe('5')
    expect(press('ArrowLeft', { altKey: true })).toBe('5')
    // From another page Ctrl+E goes to the current one, then to the page on screen.
    act(() => emit.stackCommand('focus-tree'))
    expect(document.activeElement?.getAttribute('data-row-id')).toBe('3')
    expect(api.prompt.focusPage).not.toHaveBeenCalled()
    act(() => emit.stackCommand('focus-tree'))
    expect(api.prompt.focusPage).toHaveBeenCalledOnce()
    // Only Enter opens a page.
    expect(api.stacks.goToNode).not.toHaveBeenCalled()
    const hintText = document.getElementById(
      screen.getByRole('tree').getAttribute('aria-describedby')!,
    )!.textContent
    expect(hintText?.trim()).toBe('Ctrl+E current ← back → forward Home root End leaf Enter open')
  })

  describe('the name over the pages', () => {
    let view: HTMLIFrameElement
    /** Opens the editor in the view over the page (another document). */
    const openEditor = async (ownWindow = false) => {
      vi.spyOn(window, 'open').mockImplementation(() => {
        view = document.body.appendChild(document.createElement('iframe'))
        view.contentWindow!.close = () => view.remove()
        return view.contentWindow
      })
      const fake = fakeApi({ stacks: state([row(1, 0)], 1) })
      render(<TabList ownWindow={ownWindow} />)
      await act(async () => {})
      const name = screen.getByRole('button', { name: /^page-1/ })
      fireEvent.click(name)
      await act(async () => {})
      const editor = within(view.contentDocument!.body)
      return { ...fake, name, editor, box: editor.getByRole('textbox', { name: 'Name' }) }
    }
    afterEach(() => {
      vi.restoreAllMocks()
      document.querySelectorAll('iframe').forEach((frame) => frame.remove())
    })

    it('edits the name, in a window of its own too', async () => {
      for (const own of [false, true]) {
        const { api, editor, box } = await openEditor(own)
        expect(window.open).toHaveBeenLastCalledWith('about:blank', 'stack-editor')
        expect((box as HTMLInputElement).value).toBe('page-1')
        fireEvent.change(box, { target: { value: 'Docs' } })
        // Another tab has that name.
        expect(editor.getByText('Enter: docs-2 · Escape: cancel')).toBeTruthy()
        fireEvent.keyDown(box, { key: 'Enter' })
        expect(api.stacks.rename.mock.calls).toEqual([['s1', 'Docs']])
        expect(view.isConnected).toBe(false)
        expect(api.prompt.focusPage).toHaveBeenCalledOnce()
        cleanup()
      }
    })

    it('keeps the name with Escape or when nothing was typed, and saves it on leaving', async () => {
      const { api, name, box } = await openEditor()
      fireEvent.blur(box)
      fireEvent.change(box, { target: { value: 'x' } })
      fireEvent.keyDown(box, { key: 'Escape' })
      expect(view.isConnected).toBe(false)
      expect(api.stacks.rename).not.toHaveBeenCalled()

      fireEvent.click(name)
      await act(async () => {})
      const again = within(view.contentDocument!.body).getByRole('textbox', { name: 'Name' })
      fireEvent.change(again, { target: { value: 'Films' } })
      fireEvent.blur(again)
      expect(api.stacks.rename.mock.calls).toEqual([['s1', 'Films']])
      fireEvent.pointerDown(document.body)
      expect(view.isConnected).toBe(false)
    })

    it('changes the colour and the icon at once', async () => {
      const { api, editor } = await openEditor()
      fireEvent.click(editor.getByRole('radio', { name: 'green' }))
      expect(api.stacks.setLook).toHaveBeenLastCalledWith('s1', { color: 'green', icon: null })
      fireEvent.click(editor.getByRole('radio', { name: 'cup' }))
      expect(api.stacks.setLook).toHaveBeenLastCalledWith('s1', { color: 'blue', icon: 'cup' })
      expect(view.isConnected).toBe(true)
    })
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

  it('reloads and opens a new stack from the shortcuts; the ribbon has the buttons', async () => {
    const { api, emit } = await renderHeader(state([row(1, 0), row(2, 1)], 2))
    expect(screen.queryByRole('button', { name: 'Reload page' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'New tab' })).toBeNull()
    act(() => emit.stackCommand('reload'))
    act(() => emit.stackCommand('new'))
    expect(api.navigation.reload).toHaveBeenCalledTimes(1)
    expect(api.stacks.create).toHaveBeenCalledTimes(1)
  })

  it('goes back and forward with Alt+← and Alt+→', async () => {
    const { api, emit } = await renderHeader(state([row(1, 0), row(2, 1)], 2))
    act(() => emit.stackCommand('page-back'))
    expect(api.navigation.back).toHaveBeenCalledOnce()
    act(() => emit.stackCommand('page-forward'))
    expect(api.navigation.forward).toHaveBeenCalledOnce()
  })

  it('closes a page from its × or Delete, and the active one with the shortcut', async () => {
    const { api, emit } = await renderHeader(state([row(1, 0), row(2, 1), row(3, 1)], 3))
    const active = screen.getByRole('button', { name: 'Close Page 3' })
    expect(active.title).toBe('Close page (Ctrl+W)\nClose with child pages (Ctrl+Alt+W)')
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
    expect(api.stacks.closeBranch).not.toHaveBeenCalled()
  })

  describe('closing a page with children', () => {
    const all = [row(1, 0), row(2, 1, false), row(3, 2), row(4, 1)]
    const leaving = () =>
      [...document.querySelectorAll<HTMLElement>('.stack-row.leaving')].map(
        (item) => [item.textContent, parseInt(item.style.getPropertyValue('--leaves-at'))] as const,
      )
    const closed = { id: 1, title: 'Page 2', children: 1 }

    it('closes only the page itself with its ×, without an animation', async () => {
      const { api } = await renderHeader(state(all, 2))
      fireEvent.click(screen.getByRole('button', { name: 'Close Page 2' }))
      expect(api.stacks.closeNode).toHaveBeenCalledWith(2)
      expect(api.stacks.closeBranch).not.toHaveBeenCalled()
      expect(leaving()).toEqual([])
    })

    it('shows the pages go, the leaves first, then the tree without them', async () => {
      const { api, emit } = await renderHeader(state(all, 2))
      vi.useFakeTimers()
      act(() => emit.stackCommand('close-branch'))
      expect(api.stacks.closeBranch).toHaveBeenCalledWith(2)
      act(() => emit.stacks({ ...state([row(1, 0), row(4, 1)], 1), closed }))
      const [parent, child] = leaving()
      expect([parent![0], child![0]]).toEqual(['Page 2', 'Page 3'])
      expect(child![1]).toBeLessThan(parent![1])
      // They're closed: only the others can be used.
      expect(items()).toEqual(['1:Page 1', '2:Page 4'])
      act(() => vi.advanceTimersByTime(2000))
      expect(leaving()).toEqual([])
      expect(items()).toEqual(['1:Page 1', '2:Page 4'])
    })

    it('shows a whole stack go before the next one', async () => {
      const { emit } = await renderHeader(state(all, 1))
      vi.useFakeTimers()
      act(() => emit.stackCommand('close-branch'))
      const next = state([row(1, 0)], 1)
      next.stacks = [next.stacks[1]!]
      next.current = { ...next.current!, id: 's2', name: 'docs' }
      act(() => emit.stacks(next))
      expect(leaving()).toHaveLength(4)
      expect(document.querySelector('.stack-switcher')!.textContent).toBe('page-1')
      act(() => vi.advanceTimersByTime(2000))
      expect(screen.getByRole('button', { name: /^docs/ })).toBeTruthy()
      expect(items()).toEqual(['1:Page 1'])
    })

    it('skips the animation for a page without children and with reduced motion', async () => {
      const { api, emit } = await renderHeader(state(all, 4))
      act(() => emit.stackCommand('close-branch'))
      expect(leaving()).toEqual([])
      act(() => emit.stacks(state(all, 2)))
      vi.stubGlobal('matchMedia', () => ({ matches: true }))
      act(() => emit.stackCommand('close-branch'))
      expect(api.stacks.closeBranch).toHaveBeenCalledTimes(2)
      expect(leaving()).toEqual([])
    })

    it('offers Undo for a while, longer with the pointer on it', async () => {
      const { api, emit } = await renderHeader(state(all, 2))
      vi.useFakeTimers()
      act(() => emit.stackCommand('close-branch'))
      act(() => emit.stacks({ ...state([row(1, 0), row(4, 1)], 1), closed }))
      expect(screen.getByText('and 1 page opened from it')).toBeTruthy()
      const undo = screen.getByRole('button', { name: 'Undo' })
      fireEvent.mouseEnter(undo.parentElement!)
      act(() => vi.advanceTimersByTime(UNDO_MS * 2))
      fireEvent.click(undo)
      expect(api.stacks.undoClose).toHaveBeenCalledWith(1)
      // The pages are back at once, also during the animation.
      act(() => emit.stacks({ ...state(all, 1), closed }))
      expect(leaving()).toEqual([])
      fireEvent.mouseLeave(undo.parentElement!)
      act(() => vi.advanceTimersByTime(UNDO_MS))
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
      // The next close is offered again.
      act(() => emit.stacks({ ...state(all, 1), closed: { ...closed, id: 2 } }))
      expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy()
    })
  })

  it('neither closes pages nor opens stacks while the assistant runs; reload still works', async () => {
    const { api, emit } = await renderHeader(state([row(1, 0), row(2, 1)], 2))
    act(() => emit.state({ ...idleState, status: 'running' }))
    expect(
      (screen.getByRole('button', { name: 'Close Page 2' }) as HTMLButtonElement).disabled,
    ).toBe(true)
    act(() => emit.stackCommand('new'))
    act(() => emit.stackCommand('close-page'))
    act(() => emit.stackCommand('close-branch'))
    act(() => emit.stackCommand('reload'))
    expect(api.stacks.create).not.toHaveBeenCalled()
    expect(api.stacks.closeNode).not.toHaveBeenCalled()
    expect(api.stacks.closeBranch).not.toHaveBeenCalled()
    expect(api.navigation.reload).toHaveBeenCalledTimes(1)
  })

  it('shows the sound indicator on the current page, which mutes without navigating', async () => {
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
          letter: 'S',
        },
        {
          id: 's2',
          name: 'docs',
          rootTitle: 'Docs',
          pages: 1,
          audio: 'playing',
          color: 'blue',
          letter: 'S',
        },
      ],
    })
    const { api, emit } = await renderHeader(withAudio('playing'))
    const buttons = () => tree().queryAllByRole('button', { name: /mute/i })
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
    const box = () => screen.getByRole('combobox', { name: 'Search page history in this tab' })
    const glass = () => screen.getByRole('button', { name: 'Search page history' })
    const popup = () => screen.queryByRole('dialog', { name: 'Search page history' })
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

    it('opens the search box from the magnifying glass and Ctrl+Shift+F, and closes it like a menu', async () => {
      const { api, emit } = await renderHeader(state(rowsOf, 3))
      expect(popup()).toBeNull()
      expect(glass().title).toBe('Search page history (Ctrl+Shift+F)')
      fireEvent.click(glass())
      expect(document.activeElement).toBe(box())
      expect(glass().getAttribute('aria-expanded')).toBe('true')
      expect(results).toThrow()
      fireEvent.click(glass())
      expect(popup()).toBeNull()
      expect(api.prompt.focusPage).toHaveBeenCalledOnce()

      act(() => emit.stackCommand('search'))
      fireEvent.change(box(), { target: { value: 'ho' } })
      // Asked for again: the text is selected, to type another.
      act(() => emit.stackCommand('search'))
      const input = box() as HTMLInputElement
      expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(['ho', 0, 2])
      fireEvent.pointerDown(document.body)
      expect(popup()).toBeNull()
      act(() => emit.stackCommand('search'))
      expect((box() as HTMLInputElement).value).toBe('')
      fireEvent.blur(window)
      expect(popup()).toBeNull()
      // Nothing to search in.
      act(() => emit.stacks(state([], 0)))
      act(() => emit.stackCommand('search'))
      expect(popup()).toBeNull()
      expect((glass() as HTMLButtonElement).disabled).toBe(true)
    })

    it('finds pages by any words of the title or URL, with the matches marked', async () => {
      await renderHeader(state(rowsOf, 3))
      fireEvent.click(glass())
      fireEvent.change(box(), { target: { value: 'ho' } })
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
      fireEvent.click(glass())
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
      expect(popup()).toBeNull()
      expect(api.prompt.focusPage).toHaveBeenCalledOnce()
      fireEvent.click(glass())
      fireEvent.change(box(), { target: { value: 'hock' } })
      fireEvent.click(screen.getByRole('option'))
      expect(api.stacks.goToNode).toHaveBeenLastCalledWith(4)
    })

    it('closes with Escape and returns to the active row or the page, where it was opened', async () => {
      const { api } = await renderHeader(state(rowsOf, 3))
      tree().getByText('Home').closest('li')!.focus()
      type('h')
      fireEvent.keyDown(box(), { key: 'Escape' })
      expect(popup()).toBeNull()
      expect(focused()).toBe('3')
      expect(api.prompt.focusPage).not.toHaveBeenCalled()
      fireEvent.click(glass())
      fireEvent.keyDown(box(), { key: 'Escape' })
      expect(popup()).toBeNull()
      expect(api.prompt.focusPage).toHaveBeenCalledOnce()
    })

    it('moves typing in the tree into the search box; Space and Escape still work', async () => {
      const { api } = await renderHeader(state(rowsOf, 3))
      tree().getByText('Home').closest('li')!.focus()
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
      tree().getByText('Page 1').closest('li')!.focus()
      type('z')
      expect(results()).toEqual(['Zebrahttps://site.example/3'])
    })
  })
})
