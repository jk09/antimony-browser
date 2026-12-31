// What a script declares. Pure: no electron, Node or React imports.

export const MAX_TITLE = 80
export const MAX_CODE = 50_000
export const MAX_DAYS = 366
const MAX_PARAMS = 10
const MAX_VALUE = 10_000

/** What a script may read; anything it didn't declare is refused while it runs. */
export interface ScriptNeeds {
  /** Days of history back from now, or all of it; null: none. */
  history: number | 'all' | null
  bookmarks: boolean
  tabs: boolean
  page: boolean
}

/** What a script may ask for; the user allows each list, and picks where a file goes. */
export const changeKinds = [
  'open',
  'group',
  'rename',
  'move',
  'close',
  'bookmark',
  'save-file',
] as const
export type ChangeKind = (typeof changeKinds)[number]

export interface ScriptDefinition {
  title: string
  code: string
  needs: ScriptNeeds
  /** Anything else it asks to change is refused. */
  changes: ChangeKind[]
  /** What it gets as `params`: the arguments typed after /name. Always strings, never code. */
  params: Record<string, string>
}

/** What a script reads, in the user's words. */
export function describeNeeds(needs: ScriptNeeds): string[] {
  const { history, bookmarks, tabs, page } = needs
  return [
    ...(history === 'all' ? ['all of your history'] : []),
    ...(typeof history === 'number'
      ? [`your history (up to ${history} day${history === 1 ? '' : 's'})`]
      : []),
    ...(bookmarks ? ['your bookmarks'] : []),
    ...(tabs ? ['your open tabs'] : []),
    ...(page ? ['the page you see'] : []),
  ]
}

/** What a script may ask to do, in the user's words. */
export function describeChanges(changes: readonly ChangeKind[]): string[] {
  const words: Record<ChangeKind, string> = {
    open: 'open pages',
    group: 'group tabs',
    rename: 'rename tabs',
    move: 'move tabs',
    close: 'close tabs and pages',
    bookmark: 'bookmark pages',
    'save-file': 'save files',
  }
  return changeKinds.filter((kind) => changes.includes(kind)).map((kind) => words[kind])
}

/** `close, open` → what it means; throws a TypeError the model can read. */
export function parseChangeKinds(value: unknown): ChangeKind[] {
  if (value === undefined) return []
  if (typeof value !== 'string') throw new TypeError('changes is a string such as "close, open"')
  const given = value.split(/[\s,]+/).filter(Boolean)
  const unknown = given.find((item) => !(changeKinds as readonly string[]).includes(item))
  if (unknown !== undefined) {
    throw new TypeError(
      `changes: ${unknown.slice(0, 40)} is unknown; use ${changeKinds.join(', ')}`,
    )
  }
  return changeKinds.filter((kind) => given.includes(kind))
}

/** What `now` reads that `before` didn't. */
export function addedNeeds(before: ScriptNeeds, now: ScriptNeeds): string[] {
  const days = ({ history }: ScriptNeeds) => (history === 'all' ? Infinity : (history ?? 0))
  return describeNeeds({
    history: days(now) > days(before) ? now.history : null,
    bookmarks: now.bookmarks && !before.bookmarks,
    tabs: now.tabs && !before.tabs,
    page: now.page && !before.page,
  })
}

function parseParams(value: unknown): Record<string, string> {
  if (value === undefined) return {}
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError('args: an object with a string for each parameter')
  }
  const entries = Object.entries(value)
  if (
    entries.length > MAX_PARAMS ||
    !entries.every(
      ([name, item]) =>
        /^[a-z][a-z0-9_]{0,31}$/.test(name) && typeof item === 'string' && item.length <= MAX_VALUE,
    )
  ) {
    throw new TypeError(
      `args: up to ${MAX_PARAMS} strings, named with lowercase letters, digits and _`,
    )
  }
  return Object.fromEntries(entries)
}

/** `history:7, tabs` → what it means; throws a TypeError the model can read. */
export function parseNeeds(value: unknown): ScriptNeeds {
  if (typeof value !== 'string') throw new TypeError('needs is a string such as "history:7, tabs"')
  const needs: ScriptNeeds = { history: null, bookmarks: false, tabs: false, page: false }
  for (const item of value.split(/[\s,]+/).filter(Boolean)) {
    const history = /^history:(all|\d{1,3})$/.exec(item)
    if (history) {
      const days = history[1] === 'all' ? 'all' : Number(history[1])
      if (days !== 'all' && (days < 1 || days > MAX_DAYS)) {
        throw new TypeError(`needs: history:<days> takes 1 to ${MAX_DAYS} days, or history:all`)
      }
      needs.history = days
    } else if (item === 'bookmarks' || item === 'tabs' || item === 'page') needs[item] = true
    else {
      throw new TypeError(
        `needs: ${item.slice(0, 40)} is unknown; use history:<days>, history:all, bookmarks, tabs or page`,
      )
    }
  }
  return needs
}

/** Checks what the model sent as a script; throws a TypeError it can read. */
export function parseDefinition(value: {
  title?: unknown
  code?: unknown
  needs?: unknown
  changes?: unknown
  args?: unknown
}): ScriptDefinition {
  const title = typeof value.title === 'string' ? value.title.replace(/\s+/g, ' ').trim() : ''
  if (!title || title.length > MAX_TITLE) {
    throw new TypeError(`title: 1 to ${MAX_TITLE} characters`)
  }
  const { code } = value
  if (typeof code !== 'string' || !code.trim() || code.length > MAX_CODE) {
    throw new TypeError(`code: 1 to ${MAX_CODE} characters`)
  }
  return {
    title,
    code,
    needs: parseNeeds(value.needs),
    changes: parseChangeKinds(value.changes),
    params: parseParams(value.args),
  }
}
