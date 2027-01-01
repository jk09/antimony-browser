// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeApi } from '../../../app/renderer/fake-api'
import type { NavigationState } from '../../navigation/ipc'
import type { PageSound } from '../../stacks/ipc'
import type { MenuEntry } from '../ipc'
import { Ribbon } from './Ribbon'

const item = (id: string, name: string, extra: Partial<MenuEntry> = {}): MenuEntry => ({
  id,
  name,
  label: name,
  enabled: true,
  ...extra,
})
const menu = [
  item('file', 'File', {
    children: [
      item('stacks-new', 'New Tab', { accelerator: 'Ctrl+T' }),
      item('stacks-page-back', 'Previous Page', { accelerator: 'Alt+Left' }),
      item('find', 'Find', { accelerator: 'Ctrl+F' }),
      item('stacks-close-page', 'Close Page'),
    ],
  }),
  item('edit', 'Edit', {
    children: [item('copy', 'Copy'), item('paste', 'Paste', { enabled: false })],
  }),
]
const shown: NavigationState = {
  url: 'https://example.com/',
  title: 'Example',
  loading: false,
  canGoBack: true,
  canGoForward: false,
  zoom: 1,
  covered: false,
}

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
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const disabled = (name: string | RegExp) => button(name).getAttribute('aria-disabled') === 'true'

async function setup() {
  const fake = fakeApi({ menu })
  render(<Ribbon />)
  await settle()
  const page = (changes: Partial<NavigationState> = {}) =>
    act(() => fake.emit.navigation({ ...shown, ...changes }))
  return { ...fake.api, page }
}
/** A click with the mouse: `detail` counts the clicks. */
async function click(name: string | RegExp) {
  fireEvent.pointerDown(button(name))
  fireEvent.click(button(name), { detail: 1 })
  await settle()
}

describe('Ribbon icons', () => {
  it('act on the page at once and leave the keyboard where it was', async () => {
    const { navigation, menu: api, page } = await setup()
    page()
    expect(button('Back').title).toBe('Back (Alt+←)')
    await click('Back')
    expect(navigation.back).toHaveBeenCalledOnce()
    expect(api.barOpening).toHaveBeenCalledOnce()
    expect(api.barLeave).toHaveBeenCalledOnce()
    expect(disabled('Forward')).toBe(true)
    await click('Forward')
    expect(navigation.forward).not.toHaveBeenCalled()

    await click('Reload page')
    expect(navigation.reload).toHaveBeenCalledOnce()
    page({ loading: true })
    await click('Stop loading')
    expect(navigation.stop).toHaveBeenCalledOnce()
  })

  it('zoom the page and show by how much', async () => {
    const { navigation, page } = await setup()
    page({ zoom: 1.25 })
    expect(button(/^Page zoom/).textContent).toBe('125%')
    await click('Zoom page in')
    await click('Zoom page out')
    await click(/^Page zoom 125%/)
    expect(navigation.zoom.mock.calls).toEqual([[1], [-1], [0]])
  })

  it('turn the viewer mode on and show that it is', async () => {
    const fake = fakeApi({ menu })
    render(<Ribbon />)
    await settle()
    act(() => fake.emit.navigation(shown))
    const { settings } = await fake.api.viewer.state()
    act(() => fake.emit.viewer({ mode: 'off', settings }))
    expect(button('Viewer mode').getAttribute('aria-pressed')).toBe('false')
    await click('Viewer mode')
    expect(fake.api.viewer.toggle).toHaveBeenCalledOnce()
    act(() => fake.emit.viewer({ mode: 'on', settings }))
    expect(button('Viewer mode').getAttribute('aria-pressed')).toBe('true')
  })

  it('wait while there is no page to act on, except for the tabs', async () => {
    const { menu: api, navigation, page } = await setup()
    const all = ['Back', 'Reload page', 'Zoom page in', 'Viewer mode']
    expect(all.map(disabled)).toEqual([true, true, true, true])
    page({ covered: true })
    expect(all.map(disabled)).toEqual([true, true, true, true])
    // A page that couldn't load can be left and tried again.
    page({ problem: { kind: 'load', url: 'https://example.com/' } })
    expect(all.map(disabled)).toEqual([false, false, true, true])
    page({ covered: true })
    await click('Reload page')
    expect(navigation.reload).not.toHaveBeenCalled()
    await click('New tab')
    expect(api.barPick).toHaveBeenCalledWith(['File', 'New Tab'])
  })

  it('are there on macOS too, without the folders its menu bar has', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Macintosh; Intel Mac OS X')
    await setup()
    expect(button('Back')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
  })
})

describe('Ribbon update', () => {
  it('shows a newer version and goes on with it on a click', async () => {
    const fake = fakeApi({ menu })
    render(<Ribbon />)
    await settle()
    const { update } = fake.api
    expect(screen.queryByRole('group', { name: 'Update' })).toBeNull()

    act(() => fake.emit.update({ kind: 'available', version: '0.2.0' }))
    expect(button('Update to Antimony 0.2.0').textContent).toBe('Update to 0.2.0')
    await click('Update to Antimony 0.2.0')
    expect(update.run).toHaveBeenCalledOnce()
    act(() => fake.emit.update({ kind: 'downloading', version: '0.2.0', percent: 42 }))
    expect(disabled('Downloading Antimony 0.2.0, 42%')).toBe(true)
    await click('Downloading Antimony 0.2.0, 42%')
    expect(update.run).toHaveBeenCalledOnce()
    act(() => fake.emit.update({ kind: 'ready', version: '0.2.0' }))
    await click('Restart to update to Antimony 0.2.0')
    expect(update.run).toHaveBeenCalledTimes(2)
  })

  it('answers Check for Updates, and lets a failed check or download be tried again', async () => {
    const fake = fakeApi({ menu })
    render(<Ribbon />)
    await settle()
    act(() => fake.emit.update({ kind: 'checking' }))
    expect(disabled('Checking for updates')).toBe(true)
    act(() => fake.emit.update({ kind: 'current', version: '0.1.0' }))
    expect(disabled('Antimony 0.1.0 is the newest version')).toBe(true)
    act(() => fake.emit.update({ kind: 'failed' }))
    await click(/^Couldn’t check for updates/)
    act(() => fake.emit.update({ kind: 'available', version: '0.2.0', failed: true }))
    expect(button(/^Update to/).textContent).toBe('Download failed, try again')
    await click(/^Update to/)
    expect(fake.api.update.run).toHaveBeenCalledTimes(2)
  })
})

describe('Ribbon sound', () => {
  const sound = (stackId: string, changes: Partial<PageSound> = {}): PageSound => ({
    stackId,
    name: stackId,
    title: `Page of ${stackId}`,
    audible: false,
    muted: false,
    ...changes,
  })
  const setup = async () => {
    const fake = fakeApi({ menu })
    render(<Ribbon />)
    await settle()
    const sounds = (...pages: PageSound[]) => act(() => fake.emit.sound(pages))
    return { ...fake.api, sounds }
  }
  const rows = () =>
    popup()
      .getAllByRole('menuitemcheckbox')
      .map((row) => `${row.getAttribute('aria-label')} ${row.getAttribute('aria-checked')}`)

  it('shows whether a page plays or sound is muted, and mutes or unmutes all pages', async () => {
    const { stacks, sounds } = await setup()
    const speaker = () => {
      const found = button(/^(Mute|Unmute) all pages$/)
      return [found.title, found.getAttribute('aria-pressed'), found.classList.contains('active')]
    }
    expect(disabled('Mute all pages')).toBe(true)
    await click('Mute all pages')
    expect(stacks.muteAll).not.toHaveBeenCalled()

    sounds(sound('news'), sound('music'))
    expect(speaker()).toEqual(['Mute all pages', 'false', false])
    sounds(sound('news', { muted: true }), sound('music', { audible: true }))
    expect(speaker()).toEqual(['Mute all pages – a page plays sound', 'false', true])
    await click('Mute all pages')
    expect(stacks.muteAll).toHaveBeenLastCalledWith(true)
    // The only page that plays is muted.
    sounds(sound('news'), sound('music', { audible: true, muted: true }))
    expect(speaker()).toEqual(['Unmute all pages', 'true', false])
    await click('Unmute all pages')
    expect(stacks.muteAll).toHaveBeenLastCalledWith(false)
  })

  it('lists only the pages that play sound, muted or not, and mutes them one by one', async () => {
    const { stacks, sounds } = await setup()
    sounds(
      sound('news'),
      sound('music', { audible: true }),
      sound('talk', { audible: true, muted: true }),
      sound('docs', { muted: true }),
    )
    await click('Mute single pages')
    expect(rows()).toEqual([
      'Mute Page of music, music, playing false',
      'Mute Page of talk, talk, muted true',
    ])
    fireEvent.click(popup().getByRole('menuitemcheckbox', { name: /music/ }))
    expect(stacks.setMuted).toHaveBeenLastCalledWith('music', true)
    fireEvent.click(popup().getByRole('menuitemcheckbox', { name: /talk/ }))
    expect(stacks.setMuted).toHaveBeenLastCalledWith('talk', false)
    sounds(sound('news', { audible: true }), sound('music'))
    expect(rows()).toEqual(['Mute Page of news, news, playing false'])
    sounds()
    expect(popup().getByText('No page plays sound.')).toBeTruthy()
  })

  it('has its list beside the folders for the keys and the pointer', async () => {
    const { sounds } = await setup()
    sounds(sound('news', { audible: true }))
    fireEvent.keyDown(button('Mute single pages'), { key: 'ArrowDown' })
    await settle()
    expect(focused()).toContain('Page of news')
    fireEvent.keyDown(overlays.at(-1)!.contentDocument!.activeElement!, { key: 'ArrowRight' })
    await settle()
    expect(popup().getByRole('menu', { name: 'Page' })).toBeTruthy()
    fireEvent.pointerEnter(button('Mute single pages'))
    await settle()
    expect(popup().getByRole('menu', { name: 'Mute single pages' })).toBeTruthy()
  })
})

describe('Ribbon folders', () => {
  it('open over the page and run their items', async () => {
    const { menu: api } = await setup()
    await click('Page')
    expect(api.barOpening).toHaveBeenCalledOnce()
    expect(button('Page').getAttribute('aria-expanded')).toBe('true')
    expect(window.open).toHaveBeenCalledWith('about:blank', 'menu-bar')
    expect(api.barPlace).toHaveBeenCalled()
    expect(popup().getAllByRole('separator')).toHaveLength(1)
    fireEvent.click(popup().getByRole('menuitem', { name: /Find.*Ctrl\+F/ }))
    expect(api.barPick).toHaveBeenCalledWith(['File', 'Find'])
    expect(isOpen()).toBe(false)
  })

  it('leave a disabled item alone', async () => {
    const { menu: api } = await setup()
    await click('Edit')
    fireEvent.click(popup().getByRole('menuitem', { name: 'Paste' }))
    expect(api.barPick).not.toHaveBeenCalled()
    expect(isOpen()).toBe(true)
  })

  it('follow the pointer while one is open, in the same view', async () => {
    const { menu: api } = await setup()
    fireEvent.pointerEnter(button('Edit'))
    expect(window.open).not.toHaveBeenCalled()
    await click('Page')
    fireEvent.pointerEnter(button('Edit'))
    await settle()
    expect(popup().getByRole('menu', { name: 'Edit' })).toBeTruthy()
    expect(window.open).toHaveBeenCalledOnce()
    expect(api.barOpening).toHaveBeenCalledOnce()
    // Its button closes it and gives the keyboard back.
    await click('Edit')
    expect(isOpen()).toBe(false)
    expect(api.barLeave).toHaveBeenCalledOnce()
  })

  it('work with the keys', async () => {
    const { menu: api } = await setup()
    button('Page').focus()
    fireEvent.keyDown(button('Page'), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(button('Edit'))
    fireEvent.keyDown(button('Edit'), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(button('Back'))
    fireEvent.keyDown(button('Back'), { key: 'End' })
    fireEvent.keyDown(button('Edit'), { key: 'ArrowLeft' })
    fireEvent.keyDown(button('Page'), { key: 'ArrowDown' })
    await settle()
    const press = async (key: string) => {
      fireEvent.keyDown(overlays.at(-1)!.contentDocument!.activeElement!, { key })
      await settle()
    }
    expect(focused()).toContain('Find')
    await press('ArrowDown')
    expect(focused()).toBe('Close Page')
    await press('ArrowDown')
    expect(focused()).toContain('Find')
    await press('ArrowRight')
    expect(focused()).toBe('Copy')
    await press('Escape')
    expect(isOpen()).toBe(false)
    expect(api.barLeave).toHaveBeenCalledOnce()
  })

  it('do nothing on Alt, and close when something else is pressed', async () => {
    const { menu: api, navigation, page } = await setup()
    page()
    fireEvent.keyDown(window, { key: 'Alt', altKey: true })
    fireEvent.keyUp(window, { key: 'Alt' })
    expect(window.open).not.toHaveBeenCalled()
    await click('Page')
    fireEvent.pointerDown(document.body)
    expect(isOpen()).toBe(false)
    expect(api.barLeave).not.toHaveBeenCalled()
    // An icon too, which acts as well.
    await click('Page')
    await click('Back')
    expect(isOpen()).toBe(false)
    expect(navigation.back).toHaveBeenCalledOnce()
  })
})
