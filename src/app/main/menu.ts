import type { MenuItemConstructorOptions } from 'electron'
import type { ZoomDirection } from './zoom'

/**
 * The View menu: Electron's standard items, with zoom items that call `zoom` (the chrome UI's zoom)
 * instead of Electron's roles. Hidden items add the other usual zoom keys (Ctrl+= and the keypad);
 * hidden items' accelerators still work.
 */
function viewMenu(zoom: (direction: ZoomDirection) => void): MenuItemConstructorOptions[] {
  const item = (
    label: string,
    direction: ZoomDirection,
    accelerator: string,
    /** Only the visible items have one: the ribbon places them by it (features/menu). */
    id?: string,
  ): MenuItemConstructorOptions => ({
    label,
    accelerator,
    click: () => zoom(direction),
    ...(id ? { id } : { visible: false, acceleratorWorksWhenHidden: true }),
  })
  // No `reload` role: Ctrl/Cmd+R reloads the page (stacks); Ctrl/Cmd+Shift+R reloads the chrome UI.
  return [
    { role: 'forceReload' },
    { role: 'toggleDevTools' },
    { type: 'separator' },
    item('Actual Size', 0, 'CommandOrControl+0', 'interface-actual-size'),
    item('Actual Size', 0, 'CommandOrControl+num0'),
    item('Zoom In', 1, 'CommandOrControl+Plus', 'interface-zoom-in'),
    item('Zoom In', 1, 'CommandOrControl+='),
    item('Zoom In', 1, 'CommandOrControl+numadd'),
    item('Zoom Out', -1, 'CommandOrControl+-', 'interface-zoom-out'),
    item('Zoom Out', -1, 'CommandOrControl+numsub'),
    { type: 'separator' },
    { role: 'togglefullscreen' },
  ]
}

/**
 * The application menu: features' File items plus Electron's standard menus, which keep copy,
 * paste and the other editing shortcuts working in the chrome UI's text fields.
 */
export function appMenuTemplate(
  fileItems: MenuItemConstructorOptions[],
  platform: NodeJS.Platform,
  zoom: (direction: ZoomDirection) => void,
): MenuItemConstructorOptions[] {
  const mac = platform === 'darwin'
  const separator: MenuItemConstructorOptions[] =
    fileItems.length > 0 ? [{ type: 'separator' }] : []
  return [
    ...(mac ? [{ role: 'appMenu' } as const] : []),
    {
      label: 'File',
      submenu: [
        ...fileItems,
        ...separator,
        // Cmd+W closes the page (stacks), so closing the window moves to Cmd+Shift+W.
        mac ? { role: 'close', accelerator: 'Cmd+Shift+W' } : { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    { label: 'View', submenu: viewMenu(zoom) },
    { role: 'windowMenu' },
  ]
}
