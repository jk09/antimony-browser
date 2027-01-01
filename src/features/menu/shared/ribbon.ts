// What the ribbon shows where. Pure: no electron, Node or React imports.
import type { MenuEntry } from '../ipc'

/** Menu items that are icons in the ribbon, by id; the folders leave them out. */
export const ICON_ITEMS = {
  back: 'stacks-page-back',
  forward: 'stacks-page-forward',
  reload: 'stacks-reload',
  newTab: 'stacks-new',
  allTabs: 'stacks-overview',
  viewer: 'viewer',
} as const

export type FolderName = 'tabs' | 'page' | 'edit' | 'assistant' | 'view' | 'more'

/** `-` separates; `*` is every item no folder names, so a feature's new item is never lost. */
const FOLDERS: { name: FolderName; label: string; items: string[] }[] = [
  {
    name: 'tabs',
    label: 'Tabs',
    items: [
      'stacks-new-window',
      'stacks-window',
      '-',
      'stacks-search',
      'stacks-focus-tree',
      'stacks-toggle',
    ],
  },
  {
    name: 'page',
    label: 'Page',
    items: ['find', 'note-page', 'fill-login', '-', 'stacks-close-page', 'stacks-close-branch'],
  },
  {
    name: 'edit',
    label: 'Edit',
    items: ['undo', 'redo', '-', 'cut', 'copy', 'paste', 'delete', '-', 'selectall'],
  },
  {
    name: 'assistant',
    label: 'Assistant',
    items: [
      'prompt',
      'prompt-sidebar',
      'prompt-field-of-view',
      '-',
      'prompt-toggle',
      'toggle-debugger',
    ],
  },
  {
    name: 'view',
    label: 'View',
    items: [
      'interface-zoom-in',
      'interface-zoom-out',
      'interface-actual-size',
      '-',
      'togglefullscreen',
      'minimize',
      'close',
      '-',
      'forcereload',
      'toggledevtools',
    ],
  },
  {
    name: 'more',
    label: 'More',
    items: ['recall', 'passwords', '-', 'appearance', 'welcome', '-', '*', '-', 'update', 'quit'],
  },
]

/** Items whose own words would be taken for the page's: its zoom and reload are icons beside them. */
const LABELS: Record<string, string> = {
  'interface-zoom-in': 'Larger Interface',
  'interface-zoom-out': 'Smaller Interface',
  'interface-actual-size': 'Normal Size (Interface and Page)',
  forcereload: 'Reload Interface',
  close: 'Close Window',
}

/** `Zoom` of Electron's window menu does something on macOS only, which has no folders. */
const LEFT_OUT = new Set<string>([...Object.values(ICON_ITEMS), 'zoom'])

export interface RibbonItem {
  label: string
  accelerator?: string
  enabled: boolean
  /** A separator comes before it. */
  separated: boolean
  /** The menu item to run, as `/menu` names it. */
  path: string[]
}

export interface RibbonFolder {
  name: FolderName
  label: string
  items: RibbonItem[]
}

/** Electron shows Ctrl+W for closing the window, but it closes the page (stacks). */
const WITHOUT_KEYS = new Set(['close'])

interface Leaf {
  id: string | undefined
  entry: MenuEntry
  path: string[]
}

const leaves = (entries: MenuEntry[], above: string[] = []): Leaf[] =>
  entries.flatMap((entry) => {
    const path = [...above, entry.name]
    return entry.children ? leaves(entry.children, path) : [{ id: entry.id, entry, path }]
  })

/** The menu item with this id, for an icon that runs it or shows its shortcut. */
export function findItem(menus: MenuEntry[], id: string): RibbonItem | undefined {
  const leaf = leaves(menus).find((each) => each.id === id)
  return leaf && toItem(leaf, false)
}

function toItem({ id, entry, path }: Leaf, separated: boolean): RibbonItem {
  return {
    label: (id && LABELS[id]) || entry.label,
    ...(entry.accelerator && !(id && WITHOUT_KEYS.has(id)) && { accelerator: entry.accelerator }),
    enabled: entry.enabled,
    separated,
    path,
  }
}

/** The application menu's items sorted into the ribbon's folders; empty folders are left out. */
export function ribbonFolders(menus: MenuEntry[]): RibbonFolder[] {
  const all = leaves(menus).filter(({ id }) => !id || !LEFT_OUT.has(id))
  const placed = new Set(FOLDERS.flatMap(({ items }) => items))
  const rest = all.filter(({ id }) => !id || !placed.has(id))
  return FOLDERS.map(({ name, label, items }) => {
    const found: RibbonItem[] = []
    let separated = false
    for (const wanted of items) {
      if (wanted === '-') {
        separated = found.length > 0
        continue
      }
      for (const leaf of wanted === '*' ? rest : all.filter(({ id }) => id === wanted)) {
        found.push(toItem(leaf, separated))
        separated = false
      }
    }
    return { name, label, items: found }
  }).filter(({ items }) => items.length > 0)
}
