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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeApi, idleState } from '../../../app/renderer/fake-api'
import type { IndexedStack, StacksState, StackSummary } from '../ipc'
import { StackOverview } from './StackOverview'

afterEach(cleanup)

const summary = (id: string, name: string, more: Partial<StackSummary> = {}): StackSummary => ({
  id,
  name,
  rootTitle: `Root of ${name}`,
  pages: 1,
  audio: null,
  color: 'blue',
  letter: 'S',
  ...more,
})

// In the user's order; last used first they are s1 (current), s2, s3.
const three: StacksState = {
  current: { id: 's1', name: 'home', rows: [], activeId: null },
  stacks: [summary('s3', 'news'), summary('s1', 'home'), summary('s2', 'docs')],
  recent: ['s1', 's2', 's3'],
}
const page = (id: number, title: string, topics = '') => ({
  id,
  title,
  url: `https://site.example/${id}`,
  topics,
})
const index: IndexedStack[] = [
  { id: 's3', pages: [page(1, 'Front page'), page(2, 'Storm Tempest', 'weather')] },
  { id: 's1', pages: [page(1, 'Bread', 'recipe, baking, Tempest oven')] },
  { id: 's2', pages: [page(1, 'Manual')] },
]

async function setup(stacks = three) {
  const fake = fakeApi({ stacks, stackIndex: index })
  render(<StackOverview />)
  await act(async () => {})
  const command = (name: Parameters<typeof fake.emit.stackCommand>[0]) =>
    act(async () => fake.emit.stackCommand(name))
  return { ...fake, command }
}
const dialog = () => screen.queryByRole('dialog', { name: 'All tabs' })
const box = () => screen.getByRole('combobox', { name: 'Search all tabs' }) as HTMLInputElement
const cards = () => Array.from(document.querySelectorAll<HTMLElement>('.overview-card'))
const nameOf = (card: Element) => card.querySelector('.overview-name')!.textContent
const names = () => cards().map(nameOf)
const selected = () =>
  cards()
    .filter((card) => card.ariaSelected === 'true')
    .map(nameOf)
const key = (name: string, more: object = {}) =>
  act(async () => void fireEvent.keyDown(document.activeElement!, { key: name, ...more }))

describe('StackOverview', () => {
  it('opens on the stack used before and stays open until Enter switches to it', async () => {
    const { api, command } = await setup()
    expect(dialog()).toBeNull()
    await command('overview-next')
    expect(dialog()).toBeTruthy()
    await vi.waitFor(() => expect(api.stacks.overviewShown).toHaveBeenLastCalledWith(true))
    expect(document.activeElement).toBe(box())
    expect(names()).toEqual(['news', 'home', 'docs'])
    expect(selected()).toEqual(['docs'])

    // Releasing the keys does nothing; pressing them again goes on to older stacks, and round.
    fireEvent.keyUp(box(), { key: 'Control' })
    expect(dialog()).toBeTruthy()
    await command('overview-next')
    expect(selected()).toEqual(['news'])
    await command('overview-next')
    expect(selected()).toEqual(['home'])
    await command('overview-previous')
    expect(selected()).toEqual(['news'])
    expect(api.stacks.switch).not.toHaveBeenCalled()

    await key('Enter')
    expect(api.stacks.switch).toHaveBeenCalledWith('s3')
    expect(dialog()).toBeNull()
    expect(api.stacks.overviewShown).toHaveBeenLastCalledWith(false)
    expect(api.prompt.focusPage).toHaveBeenCalledOnce()
  })

  it('opens a stack in a new window with Shift+Enter, Shift+click or its button', async () => {
    const { api, command } = await setup()
    const open = vi.mocked(api.stacks.openWindow)
    await command('overview-next')
    await key('Enter', { shiftKey: true })
    expect(open).toHaveBeenLastCalledWith('s2')
    expect(dialog()).toBeNull()
    await command('overview')
    await act(async () => void fireEvent.click(cards()[0]!, { shiftKey: true }))
    expect(open).toHaveBeenLastCalledWith('s3')
    await command('overview')
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Open home in a new window' })),
    )
    expect(open).toHaveBeenLastCalledWith('s1')
    expect(api.stacks.switch).not.toHaveBeenCalled()
    // The new window takes the keyboard, not the page here.
    expect(api.prompt.focusPage).not.toHaveBeenCalled()
  })

  it('goes to the window of a stack that has its own, and leaves the keyboard there', async () => {
    const [news, ...others] = three.stacks
    const { api, command } = await setup({
      ...three,
      stacks: [{ ...news!, otherWindow: true }, ...others],
    })
    await command('overview')
    expect(cards()[0]!.textContent).toContain('In another window')
    expect(screen.queryByRole('button', { name: 'Open news in a new window' })).toBeNull()
    await act(async () => void fireEvent.click(cards()[0]!))
    expect(api.stacks.switch).toHaveBeenCalledWith('s3')
    expect(dialog()).toBeNull()
    expect(api.prompt.focusPage).not.toHaveBeenCalled()
  })

  it('shows the page through it, hiding the page itself only then', async () => {
    const { api, command, emit } = await setup()
    let arrive = (_picture: string | null) => {}
    api.stacks.coverForOverview.mockImplementation(
      () => new Promise((resolve) => (arrive = resolve)),
    )
    const behind = () => document.querySelector('.overview-behind')
    await command('overview')
    // It has the keyboard at once, but can't be seen yet.
    expect(document.activeElement).toBe(box())
    expect(dialog()!.classList).toContain('opening')
    expect(api.stacks.overviewShown).not.toHaveBeenCalled()
    await act(async () => arrive('data:image/jpeg;base64,AA'))
    expect(dialog()!.classList).not.toContain('opening')
    expect(behind()!.querySelector('img')!.src).toBe('data:image/jpeg;base64,AA')
    await vi.waitFor(() => expect(api.stacks.overviewShown).toHaveBeenCalledWith(true))

    // Another stack is current now: its page isn't the one in the picture.
    await act(async () => emit.stacks({ ...three, current: { ...three.current!, id: 's2' } }))
    expect(behind()!.querySelector('img')).toBeNull()

    // Closed before the picture came: neither the overview nor a hidden page is left behind.
    await key('Escape')
    api.stacks.overviewShown.mockClear()
    await command('overview')
    await key('Escape')
    await act(async () => arrive('data:image/jpeg;base64,AA'))
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(behind()).toBeNull()
    expect(api.stacks.overviewShown).not.toHaveBeenCalledWith(true)
  })

  it('goes by an order that arrived just ahead of the keys', async () => {
    const { emit } = await setup()
    await act(async () => {
      emit.stacks({ ...three, recent: ['s2', 's1', 's3'] })
      emit.stackCommand('overview-next')
    })
    expect(selected()).toEqual(['home'])
  })

  it('closes on Escape without switching, also while a search is typed', async () => {
    const { api, command } = await setup()
    await command('overview')
    expect(selected()).toEqual(['home'])
    fireEvent.change(box(), { target: { value: 'docs' } })
    await key('Escape')
    expect(dialog()).toBeNull()
    expect(api.stacks.switch).not.toHaveBeenCalled()
    expect(api.prompt.focusPage).toHaveBeenCalledOnce()
    await command('overview-previous')
    expect(box().value).toBe('')
    expect(selected()).toEqual(['news'])
  })

  it('moves with the arrows, Home and End, and switches with a click on a card', async () => {
    const { api, command } = await setup()
    await command('overview')
    await key('ArrowRight')
    expect(selected()).toEqual(['docs'])
    await key('ArrowRight')
    expect(selected()).toEqual(['docs'])
    await key('Home')
    expect(selected()).toEqual(['news'])
    // Two cards in a row: down goes to the last one, up comes back.
    cards().forEach((card, n) =>
      Object.defineProperty(card, 'offsetTop', { value: Math.floor(n / 2) * 100 }),
    )
    await key('ArrowDown')
    expect(selected()).toEqual(['docs'])
    await key('ArrowUp')
    expect(selected()).toEqual(['news'])
    await act(async () => void fireEvent.click(cards()[2]!))
    expect(api.stacks.switch).toHaveBeenCalledWith('s2')
    expect(dialog()).toBeNull()
  })

  it('searches names, pages and topics as parts of words, and opens a page found', async () => {
    const { api, command } = await setup()
    await command('overview-next')
    fireEvent.change(box(), { target: { value: 'empes' } })
    // The page with that title first, then the one about it.
    expect(names()).toEqual(['news', 'home'])
    expect(selected()).toEqual(['news'])
    const found = within(screen.getByRole('list', { name: 'Matching pages of home' }))
    expect(found.getByRole('button').textContent).toBe('Breadrecipe, baking, Tempest oven')
    expect(found.getByText('empes', { selector: 'mark' })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('2 tabs, 2 pages')

    // Ctrl+Tab steps through the results. Enter goes to the stack, Ctrl+Enter to the page.
    await command('overview-next')
    expect(selected()).toEqual(['home'])
    await key('Enter', { ctrlKey: true })
    expect(api.stacks.openPage).toHaveBeenCalledWith('s1', 1)
    expect(dialog()).toBeNull()

    await command('overview')
    fireEvent.change(box(), { target: { value: 'storm' } })
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /Storm/ })))
    expect(api.stacks.openPage).toHaveBeenLastCalledWith('s3', 2)

    await command('overview')
    fireEvent.change(box(), { target: { value: '@doc' } })
    expect(names()).toEqual(['docs'])
    fireEvent.change(box(), { target: { value: 'zebra' } })
    expect(screen.getByText('No matching tabs')).toBeTruthy()
    await key('Enter')
    expect(dialog()).toBeTruthy()
  })

  it('doesn’t open while the assistant runs, and gives way to it and to the prompt', async () => {
    const { api, command, emit } = await setup()
    await command('overview')
    act(() => emit.open())
    expect(dialog()).toBeNull()
    expect(api.prompt.focusPage).not.toHaveBeenCalled()
    await command('overview')
    act(() => emit.state({ ...idleState, status: 'running' }))
    expect(dialog()).toBeNull()
    await command('overview-next')
    expect(dialog()).toBeNull()
  })

  it('closes a stack and stays open, with the highlight on the next one', async () => {
    const { api, command, emit } = await setup()
    await command('overview')
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Close home' })))
    expect(api.stacks.close).toHaveBeenCalledWith('s1')
    act(() =>
      emit.stacks({
        ...three,
        stacks: three.stacks.filter(({ id }) => id !== 's1'),
        recent: ['s2', 's3'],
      }),
    )
    expect(selected()).toEqual(['docs'])
    expect(document.activeElement).toBe(box())
  })

  it('renames with F2 or ✎, previewing the name it will get', async () => {
    const { api, command } = await setup()
    await command('overview-next')
    await key('F2')
    const field = screen.getByRole('textbox', { name: 'New name for docs' }) as HTMLInputElement
    expect(document.activeElement).toBe(field)
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 4])
    fireEvent.change(field, { target: { value: 'News' } })
    expect(screen.getByText('Enter: news-2 · Escape: cancel')).toBeTruthy()
    fireEvent.change(field, { target: { value: '!!' } })
    await key('Enter')
    expect(api.stacks.rename).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Rename docs' }))
    fireEvent.change(document.activeElement!, { target: { value: 'My Work' } })
    await key('Enter')
    expect(api.stacks.rename).toHaveBeenCalledWith('s2', 'My Work')
    expect(document.activeElement).toBe(box())
    // Escape only ends the edit.
    await key('F2')
    await key('Escape')
    expect(api.stacks.rename).toHaveBeenCalledTimes(1)
    expect(dialog()).toBeTruthy()
    expect(api.stacks.switch).not.toHaveBeenCalled()
  })

  it('moves stacks by drag-and-drop and Alt+↑ ↓, not in a search', async () => {
    const { api, command } = await setup()
    await command('overview')
    cards().forEach((card, n) => {
      card.getBoundingClientRect = () => ({ left: n * 20, width: 20 }) as DOMRect
    })
    // jsdom has no DragEvent: the pointer position is set on the event by hand.
    const dragOver = (item: HTMLElement, clientX: number) => {
      const event = createEvent.dragOver(item, { dataTransfer: { dropEffect: '' } })
      Object.defineProperty(event, 'clientX', { value: clientX })
      fireEvent(item, event)
    }
    const [news, , docs] = cards()
    const setData = vi.fn()
    fireEvent.dragStart(docs!, { dataTransfer: { setData, effectAllowed: '' } })
    expect(setData).toHaveBeenCalledWith('text/plain', '@docs')
    dragOver(news!, 5)
    expect(news!.className).toContain('drop-before')
    fireEvent.drop(news!, { dataTransfer: {} })
    expect(api.stacks.move).toHaveBeenLastCalledWith('s2', 0)
    fireEvent.dragStart(news!, { dataTransfer: { setData, effectAllowed: '' } })
    dragOver(docs!, 55)
    fireEvent.drop(docs!, { dataTransfer: {} })
    expect(api.stacks.move).toHaveBeenLastCalledWith('s3', 2)

    await key('ArrowDown', { altKey: true })
    expect(api.stacks.move).toHaveBeenLastCalledWith('s1', 2)
    fireEvent.change(box(), { target: { value: 'docs' } })
    await key('ArrowUp', { altKey: true })
    expect(api.stacks.move).toHaveBeenCalledTimes(3)
    expect(cards()[0]!.getAttribute('draggable')).toBe('false')
  })

  it('changes a stack’s colour and icon, and mutes it, without switching', async () => {
    const { api, command } = await setup({
      ...three,
      stacks: [summary('s1', 'home', { color: 'teal', icon: 'cup', audio: 'playing' })],
      recent: ['s1'],
    })
    await command('overview-next')
    fireEvent.click(screen.getByRole('button', { name: 'Mute home' }))
    expect(api.stacks.setMuted).toHaveBeenCalledWith('s1', true)
    fireEvent.click(screen.getByRole('button', { name: 'Colour and icon of home' }))
    const picker = screen.getByRole('dialog', { name: 'Colour and icon of home' })
    fireEvent.click(within(picker).getByRole('radio', { name: 'red' }))
    expect(api.stacks.setLook).toHaveBeenLastCalledWith('s1', { color: 'red', icon: 'cup' })
    fireEvent.click(within(picker).getByRole('radio', { name: 'letter of the site' }))
    expect(api.stacks.setLook).toHaveBeenLastCalledWith('s1', { color: 'teal', icon: null })
    await key('Escape')
    expect(screen.queryByRole('dialog', { name: 'Colour and icon of home' })).toBeNull()
    expect(dialog()).toBeTruthy()
    expect(document.activeElement).toBe(box())
    expect(api.stacks.switch).not.toHaveBeenCalled()
  })

  it('keeps the System stack first, without a name or look of the user’s', async () => {
    const { api, command } = await setup({
      ...three,
      stacks: [summary('system', 'system', { system: true }), ...three.stacks],
      recent: ['s1', 'system', 's2', 's3'],
    })
    await command('overview-next')
    expect(selected()).toEqual(['system'])
    expect(screen.queryByRole('button', { name: 'Rename system' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Colour and icon of system' })).toBeNull()
    await key('F2')
    await key('ArrowDown', { altKey: true })
    await key('ArrowRight')
    // news is first of the user's own: it can't go above the System stack.
    await key('ArrowUp', { altKey: true })
    expect(api.stacks.move).not.toHaveBeenCalled()
    await key('ArrowRight')
    await key('ArrowUp', { altKey: true })
    expect(api.stacks.move).toHaveBeenCalledWith('s1', 0)
  })

  it('goes from card to card with Tab, round and back, focus staying in the search', async () => {
    const { api, command } = await setup()
    await command('overview')
    expect(selected()).toEqual(['home'])
    await key('Tab')
    expect(selected()).toEqual(['docs'])
    await key('Tab')
    expect(selected()).toEqual(['news'])
    await key('Tab', { shiftKey: true })
    expect(selected()).toEqual(['docs'])
    expect(document.activeElement).toBe(box())

    // Through the results of a search only, also after a click on one of a card's buttons.
    fireEvent.change(box(), { target: { value: 'tempest' } })
    const [first, second] = names()
    expect(names()).toHaveLength(2)
    expect(selected()).toEqual([first])
    screen.getByRole('button', { name: `Close ${first}` }).focus()
    await key('Tab')
    expect(document.activeElement).toBe(box())
    expect(selected()).toEqual([second])
    await key('Tab')
    expect(selected()).toEqual([first])
    await key('Tab')
    await key('Enter')
    expect(api.stacks.switch).toHaveBeenCalledWith(second === 'news' ? 's3' : 's1')
  })

  it('keeps Tab in the colour and icon picker while it is open', async () => {
    const { command } = await setup()
    await command('overview')
    fireEvent.click(screen.getByRole('button', { name: 'Colour and icon of home' }))
    const picker = screen.getByRole('dialog', { name: 'Colour and icon of home' })
    expect(document.activeElement).toBe(within(picker).getByRole('radio', { name: 'blue' }))
    await key('Tab')
    expect(document.activeElement).toBe(
      within(picker).getByRole('radio', { name: 'letter of the site' }),
    )
    await key('Tab')
    expect(document.activeElement).toBe(within(picker).getByRole('radio', { name: 'blue' }))
    expect(selected()).toEqual(['home'])
  })

  it('closes the highlighted stack with Delete, but not while a search is typed', async () => {
    const { api, command } = await setup()
    await command('overview')
    fireEvent.change(box(), { target: { value: 'docs' } })
    await key('Delete')
    expect(api.stacks.close).not.toHaveBeenCalled()
    fireEvent.change(box(), { target: { value: '' } })
    await key('Tab')
    await key('Delete')
    await key('Delete', { repeat: true })
    expect(api.stacks.close).toHaveBeenCalledOnce()
  })
})

describe('folders', () => {
  /** Climbing (docs, and the folder Howse Peak with news) and Bread; home is in none. */
  const foldered: StacksState = {
    ...three,
    stacks: [
      summary('s3', 'news', { folderId: 'f2' }),
      summary('s1', 'home'),
      summary('s2', 'docs', { folderId: 'f1' }),
    ],
    folders: [
      { id: 'f1', name: 'Climbing', parentId: null },
      { id: 'f2', name: 'Howse Peak', parentId: 'f1' },
      { id: 'f3', name: 'Bread', parentId: null },
    ],
    folderView: true,
  }
  const flat: StacksState = { ...three, stacks: foldered.stacks, folders: foldered.folders! }
  const path = () =>
    within(screen.getByRole('navigation', { name: 'Folder' }))
      .getAllByRole('button')
      .map((step) => step.textContent)
  const click = (element: Element, more: object = {}) =>
    act(async () => void fireEvent.click(element, more))
  const button = (name: string | RegExp) => screen.getByRole('button', { name })
  beforeEach(() => {
    vi.spyOn(window.screen, 'availWidth', 'get').mockReturnValue(1920)
    vi.spyOn(window.screen, 'availHeight', 'get').mockReturnValue(1040)
  })
  afterEach(() => vi.restoreAllMocks())

  it('show the stacks one folder at a time, the folders first by name', async () => {
    const { api, command } = await setup(foldered)
    await command('overview')
    expect(path()).toEqual(['All tabs'])
    expect(names()).toEqual(['Bread', 'Climbing', 'home'])
    expect(selected()).toEqual(['home'])
    await click(button(/^Climbing/))
    expect(names()).toEqual(['Howse Peak', 'docs'])
    await key('Enter')
    expect(path()).toEqual(['All tabs', 'Climbing', 'Howse Peak'])
    expect(names()).toEqual(['news'])
    await key('Backspace')
    expect(path()).toEqual(['All tabs', 'Climbing'])
    expect(selected()).toEqual(['Howse Peak'])
    await click(button('All tabs'))
    expect(names()).toEqual(['Bread', 'Climbing', 'home'])
    expect(document.activeElement).toBe(box())
    expect(api.stacks.switch).not.toHaveBeenCalled()
  })

  it('leave Ctrl+Tab, Enter switching to the stack used before, wherever it is', async () => {
    const { api, command } = await setup(foldered)
    await command('overview-next')
    expect(path()).toEqual(['All tabs', 'Climbing'])
    expect(selected()).toEqual(['docs'])
    await command('overview-next')
    expect(path()).toEqual(['All tabs', 'Climbing', 'Howse Peak'])
    expect(selected()).toEqual(['news'])
    await key('Enter')
    expect(api.stacks.switch).toHaveBeenCalledWith('s3')
  })

  it('are named on the cards of the flat view; the choice of the view is kept', async () => {
    const { api, command } = await setup(flat)
    await command('overview')
    expect(names()).toEqual(['news', 'home', 'docs'])
    expect(cards()[0]!.textContent).toContain('Climbing › Howse Peak')
    await click(button('Folders'))
    expect(api.stacks.setFolderView).toHaveBeenLastCalledWith(true)
    expect(names()).toEqual(['Bread', 'Climbing', 'home'])
    await click(button('Folders'))
    expect(api.stacks.setFolderView).toHaveBeenLastCalledWith(false)
    expect(names()).toEqual(['news', 'home', 'docs'])
  })

  it('are found by name, with the stacks in them', async () => {
    const { command } = await setup(flat)
    await command('overview')
    fireEvent.change(box(), { target: { value: 'climb' } })
    expect(names()).toEqual(['Climbing', 'news', 'docs'])
    await key('Enter')
    expect(names()).toEqual(['Howse Peak', 'docs'])
    expect(box().value).toBe('')
  })

  it('open side by side, unless there are folders inside or nothing to show', async () => {
    const { api, command } = await setup(foldered)
    const open = vi.mocked(api.stacks.openFolder)
    await command('overview')
    expect(screen.queryByRole('button', { name: /side by side: (Climbing|Bread)/ })).toBeNull()
    await click(cards()[1]!, { shiftKey: true })
    expect(open).not.toHaveBeenCalled()
    await click(button(/^Climbing/))
    await key('Enter', { shiftKey: true })
    expect(open).toHaveBeenLastCalledWith('f2')
    expect(dialog()).toBeNull()
    expect(api.stacks.overviewShown).toHaveBeenLastCalledWith(false)

    await command('overview-previous')
    await click(button('Open 1 tab side by side'))
    expect(open).toHaveBeenCalledTimes(2)
  })

  it('say when not all their stacks fit on the screen', async () => {
    const many = Array.from({ length: 14 }, (_, n) => summary(`m${n}`, `m${n}`, { folderId: 'f3' }))
    const { command } = await setup({ ...foldered, stacks: many })
    await command('overview')
    expect(button('Open 12 of 14 tabs side by side: Bread')).toBeTruthy()
  })

  it('are made from the marked cards, and then named', async () => {
    const { api, command, emit } = await setup(flat)
    await command('overview')
    await click(button(/^home/), { ctrlKey: true })
    await key('ArrowRight')
    await key(' ', { ctrlKey: true })
    expect(api.stacks.switch).not.toHaveBeenCalled()
    await click(button('Group 2'))
    expect(api.stacks.createFolder).toHaveBeenCalledWith('New folder', null)
    expect(api.stacks.moveToFolder).toHaveBeenCalledWith(
      { stackIds: ['s1', 's2'], folderIds: [] },
      'new-folder',
    )
    await act(async () =>
      emit.stacks({
        ...flat,
        folders: [...flat.folders!, { id: 'new-folder', name: 'New folder', parentId: null }],
      }),
    )
    const field = screen.getByRole('textbox', { name: 'New name for New folder' })
    expect(document.activeElement).toBe(field)
    fireEvent.change(field, { target: { value: 'climbing' } })
    expect(screen.getByText('Enter: climbing (2) · Escape: cancel')).toBeTruthy()
    await key('Enter')
    expect(api.stacks.renameFolder).toHaveBeenCalledWith('new-folder', 'climbing')
    expect(button('New folder')).toBeTruthy()
  })

  it('take cards dropped on them or on the path, but not themselves', async () => {
    const { api, command } = await setup(foldered)
    await command('overview')
    const dataTransfer = { setData: vi.fn(), effectAllowed: '', dropEffect: '' }
    const drag = (from: Element, to: Element) => {
      fireEvent.dragStart(from, { dataTransfer })
      const taken = !fireEvent.dragOver(to, { dataTransfer })
      fireEvent.drop(to, { dataTransfer })
      return taken
    }
    const [bread, climbing, home] = cards()
    expect(drag(home!, bread!)).toBe(true)
    expect(api.stacks.moveToFolder).toHaveBeenLastCalledWith(
      { stackIds: ['s1'], folderIds: [] },
      'f3',
    )
    expect(drag(climbing!, bread!)).toBe(true)
    expect(drag(climbing!, climbing!)).toBe(false)
    expect(api.stacks.moveToFolder).toHaveBeenCalledTimes(2)
    await click(button(/^Climbing/))
    expect(drag(cards()[1]!, button('All tabs'))).toBe(true)
    expect(api.stacks.moveToFolder).toHaveBeenLastCalledWith(
      { stackIds: ['s2'], folderIds: [] },
      null,
    )
  })

  it('are filled with Ctrl+X and Ctrl+V, renamed with F2 and removed with Delete', async () => {
    const { api, command } = await setup(foldered)
    await command('overview')
    await key('x', { ctrlKey: true })
    await click(button(/^Bread/))
    expect(screen.getByText('This folder is empty')).toBeTruthy()
    await key('v', { ctrlKey: true })
    expect(api.stacks.moveToFolder).toHaveBeenCalledWith({ stackIds: ['s1'], folderIds: [] }, 'f3')
    await key('v', { ctrlKey: true })
    expect(api.stacks.moveToFolder).toHaveBeenCalledTimes(1)
    await click(button('All tabs'))
    await key('Home')
    await key('F2')
    fireEvent.change(document.activeElement!, { target: { value: 'Baking' } })
    await key('Enter')
    expect(api.stacks.renameFolder).toHaveBeenCalledWith('f3', 'Baking')
    await key('Delete')
    expect(api.stacks.removeFolder).toHaveBeenCalledWith('f3')
    expect(api.stacks.close).not.toHaveBeenCalled()
    expect(selected()).toEqual(['Climbing'])
  })

  it('keep the order of the stacks among all', async () => {
    const state = {
      ...foldered,
      stacks: [
        summary('s1', 'home'),
        summary('s3', 'news', { folderId: 'f2' }),
        summary('s2', 'docs'),
      ],
    }
    const { api, command } = await setup(state)
    await command('overview')
    await key('ArrowDown', { altKey: true })
    expect(api.stacks.move).toHaveBeenLastCalledWith('s1', 2)
    // The card above is a folder: nothing to change places with.
    await key('ArrowUp', { altKey: true })
    expect(api.stacks.move).toHaveBeenCalledTimes(1)
  })

  it('get the new stack started in them', async () => {
    const { api, command } = await setup(foldered)
    await command('overview')
    await click(button(/^Bread/))
    await click(button('Open a new tab'))
    expect(api.stacks.create).toHaveBeenCalledWith('f3')
  })
})
