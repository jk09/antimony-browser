// The stack of the browser's own pages (history, skills, passwords…). Pure: no electron, Node or React imports.
import { systemPageIds, type StackRow, type SystemPageId, type SystemState } from '../ipc'

/** Title, and the command that opens the page: shown and searched where other pages have a URL. */
const pages: Record<SystemPageId, { title: string; command: string }> = {
  history: { title: 'History', command: '/history' },
  'stack-history': { title: 'Stack history', command: '/history-stacks' },
  recall: { title: 'Recall', command: '/recall' },
  map: { title: 'History map', command: '/history-map' },
  skills: { title: 'Skills', command: '/skills' },
  passwords: { title: 'Passwords', command: '/passwords' },
  appearance: { title: 'Theme', command: '/settings theme' },
  welcome: { title: 'Welcome', command: '/welcome' },
}

/** What the stack list shows under the stack's name. */
export const SYSTEM_TITLE = 'Antimony’s own pages'

/** A page's node id: its place in `systemPageIds`, from 1. */
export const systemNodeId = (page: SystemPageId) => systemPageIds.indexOf(page) + 1

/** The page with this node id; undefined for any other value. */
export const systemPageAt = (nodeId: unknown): SystemPageId | undefined =>
  typeof nodeId === 'number' ? systemPageIds[nodeId - 1] : undefined

export const isSystemPage = (value: unknown): value is SystemPageId =>
  systemPageIds.includes(value as SystemPageId)

/**
 * The open system pages, in the order they were opened, and whether one is shown in place of the
 * web page. Not stored: they are gone after a restart.
 */
export class SystemStack {
  /** Oldest first. */
  private open: SystemPageId[] = []
  /** Most recently shown first; the first is the stack's active page. */
  private recent: SystemPageId[] = []
  private asked = 0
  shown = false
  lastUsedAt = 0

  get size() {
    return this.open.length
  }

  get active(): SystemPageId | null {
    return this.recent[0] ?? null
  }

  has(page: SystemPageId) {
    return this.open.includes(page)
  }

  /** Shows `page` (the active one by default), opening it if needed. */
  show(page: SystemPageId | null, now: number) {
    if (page === null) return
    if (!this.has(page)) this.open.push(page)
    this.recent = [page, ...this.recent.filter((other) => other !== page)]
    this.shown = true
    this.asked++
    this.lastUsedAt = now
  }

  /** Closes a page; the one shown before it is next. True when the last shown page went. */
  close(page: SystemPageId): boolean {
    this.open = this.open.filter((other) => other !== page)
    this.recent = this.recent.filter((other) => other !== page)
    const emptied = this.shown && this.open.length === 0
    if (emptied) this.shown = false
    return emptied
  }

  state(): SystemState {
    return { open: [...this.open], shown: this.shown ? this.active : null, asked: this.asked }
  }

  /** The pages as rows of a tree, each a root. */
  rows(): StackRow[] {
    return this.open.map((page, index) => ({
      id: systemNodeId(page),
      url: pages[page].command,
      title: pages[page].title,
      depth: 0,
      last: index === this.open.length - 1,
    }))
  }
}
