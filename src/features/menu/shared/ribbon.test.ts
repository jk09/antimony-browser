import { describe, expect, it } from 'vitest'
import type { MenuEntry } from '../ipc'
import { findItem, ribbonFolders } from './ribbon'

const item = (
  id: string | undefined,
  label: string,
  extra: Partial<MenuEntry> = {},
): MenuEntry => ({
  name: label.toLowerCase().replaceAll(' ', '-'),
  label,
  enabled: true,
  ...(id && { id }),
  ...extra,
})
const menus = [
  item(undefined, 'File', {
    children: [
      item('stacks-reload', 'Reload Page', { accelerator: 'Ctrl+R' }),
      item('stacks-close-page', 'Close Page'),
      item('stacks-close-branch', 'Close Page with Child Pages'),
      item('find', 'Find', { accelerator: 'Ctrl+F' }),
      item('brand-new', 'Brand New'),
      item(undefined, 'No Id'),
      item('quit', 'Quit'),
      item('appearance', 'Appearance'),
    ],
  }),
  item('viewmenu', 'View', { children: [item('interface-zoom-in', 'Zoom In')] }),
  item('windowmenu', 'Window', {
    children: [item('zoom', 'Zoom'), item('close', 'Close', { accelerator: 'Ctrl+W' })],
  }),
]

describe('ribbonFolders', () => {
  it('sorts the menu into folders, leaving out what is an icon, and keeps unknown items', () => {
    const shown = ribbonFolders(menus).map(({ name, items }) => [
      name,
      items.map(({ label, separated }) => (separated ? `| ${label}` : label)),
    ])
    expect(shown).toEqual([
      ['page', ['Find', '| Close Page', 'Close Page with Child Pages']],
      ['view', ['Larger Interface', '| Close Window']],
      ['more', ['Appearance', '| Brand New', 'No Id', '| Quit']],
    ])
  })

  it('names the menu item to run', () => {
    const view = ribbonFolders(menus).find(({ name }) => name === 'view')!
    expect(view.items[0]!.path).toEqual(['view', 'zoom-in'])
    // Ctrl+W closes the page, not the window.
    expect(view.items[1]).not.toHaveProperty('accelerator')
  })
})

describe('findItem', () => {
  it('finds an item in any menu by its id', () => {
    expect(findItem(menus, 'stacks-reload')).toMatchObject({
      accelerator: 'Ctrl+R',
      path: ['file', 'reload-page'],
    })
    expect(findItem(menus, 'nope')).toBeUndefined()
  })
})
