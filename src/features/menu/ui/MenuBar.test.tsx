// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeApi } from '../../../app/renderer/fake-api'
import type { MenuEntry } from '../ipc'
import { MenuBar } from './MenuBar'

const item = (name: string, extra: Partial<MenuEntry> = {}): MenuEntry => ({
  name,
  label: name,
  enabled: true,
  ...extra,
})
const menu = [
  item('File', {
    children: [item('Prompt', { accelerator: 'Ctrl+L' }), item('Quit', { separated: true })],
  }),
  item('Edit', { children: [item('Copy'), item('Paste', { enabled: false })] }),
]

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
afterEach(() => {
  cleanup()
  overlays.forEach((frame) => frame.remove())
  vi.restoreAllMocks()
})

const settle = () => act(async () => {})
const popup = () => within(overlays.at(-1)!.contentDocument!.body)
const isOpen = () => overlays.at(-1)?.isConnected ?? false
const focused = () => overlays.at(-1)!.contentDocument!.activeElement!.textContent
const top = (name: string) => screen.getByRole('menuitem', { name })

async function setup() {
  const { api } = fakeApi({ menu })
  render(<MenuBar />)
  await settle()
  return api.menu
}
/** A click with the mouse: `detail` counts the clicks. */
async function click(name: string) {
  fireEvent.pointerDown(top(name))
  fireEvent.click(top(name), { detail: 1 })
  await settle()
}

describe('MenuBar', () => {
  it('shows the menus, and none on macOS', async () => {
    await setup()
    expect(screen.getAllByRole('menuitem').map((each) => each.textContent)).toEqual([
      'File',
      'Edit',
    ])
    cleanup()
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Macintosh; Intel Mac OS X')
    const api = await setup()
    expect(screen.queryByRole('menubar')).toBeNull()
    expect(api.items).not.toHaveBeenCalled()
  })

  it('opens a menu over the page and runs its item', async () => {
    const api = await setup()
    await click('File')
    expect(api.barOpening).toHaveBeenCalledOnce()
    expect(top('File').getAttribute('aria-expanded')).toBe('true')
    expect(window.open).toHaveBeenCalledWith('about:blank', 'menu-bar')
    expect(api.barPlace).toHaveBeenCalled()
    expect(popup().getAllByRole('separator')).toHaveLength(1)
    fireEvent.click(popup().getByRole('menuitem', { name: /Prompt.*Ctrl\+L/ }))
    expect(api.barPick).toHaveBeenCalledWith(['File', 'Prompt'])
    expect(isOpen()).toBe(false)
  })

  it('leaves a disabled item alone', async () => {
    const api = await setup()
    await click('Edit')
    fireEvent.click(popup().getByRole('menuitem', { name: 'Paste' }))
    expect(api.barPick).not.toHaveBeenCalled()
    expect(isOpen()).toBe(true)
  })

  it('moves to the menu under the pointer while one is open, in the same view', async () => {
    const api = await setup()
    fireEvent.pointerEnter(top('Edit'))
    expect(window.open).not.toHaveBeenCalled()
    await click('File')
    fireEvent.pointerEnter(top('Edit'))
    await settle()
    expect(popup().getByRole('menu', { name: 'Edit' })).toBeTruthy()
    expect(window.open).toHaveBeenCalledOnce()
    expect(api.barOpening).toHaveBeenCalledOnce()
    // Its button closes it and gives the keyboard back.
    await click('Edit')
    expect(isOpen()).toBe(false)
    expect(api.barLeave).toHaveBeenCalledOnce()
  })

  it('works with the keys', async () => {
    const api = await setup()
    top('File').focus()
    fireEvent.keyDown(top('File'), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(top('Edit'))
    fireEvent.keyDown(top('Edit'), { key: 'ArrowLeft' })
    fireEvent.keyDown(top('File'), { key: 'ArrowDown' })
    await settle()
    const press = async (key: string) => {
      fireEvent.keyDown(overlays.at(-1)!.contentDocument!.activeElement!, { key })
      await settle()
    }
    expect(focused()).toContain('Prompt')
    await press('ArrowDown')
    expect(focused()).toBe('Quit')
    await press('ArrowDown')
    expect(focused()).toContain('Prompt')
    await press('ArrowUp')
    expect(focused()).toBe('Quit')
    await press('ArrowRight')
    expect(focused()).toBe('Copy')
    await press('Escape')
    expect(isOpen()).toBe(false)
    expect(api.barLeave).toHaveBeenCalledOnce()
  })

  it('does nothing on Alt, and closes when something else is pressed', async () => {
    const api = await setup()
    fireEvent.keyDown(window, { key: 'Alt', altKey: true })
    fireEvent.keyUp(window, { key: 'Alt' })
    expect(window.open).not.toHaveBeenCalled()
    await click('File')
    fireEvent.pointerDown(document.body)
    expect(isOpen()).toBe(false)
    expect(api.barLeave).not.toHaveBeenCalled()
  })
})
