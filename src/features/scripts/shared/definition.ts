// What a script declares. Pure: no electron, Node or React imports.

export const MAX_TITLE = 80
export const MAX_CODE = 50_000
export const MAX_DAYS = 366

/** What a script may read; anything it didn't declare is refused while it runs. */
export interface ScriptNeeds {
  /** Days of history back from now, or all of it; null: none. */
  history: number | 'all' | null
  bookmarks: boolean
  tabs: boolean
  page: boolean
}

export interface ScriptDefinition {
  title: string
  code: string
  needs: ScriptNeeds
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
}): ScriptDefinition {
  const title = typeof value.title === 'string' ? value.title.replace(/\s+/g, ' ').trim() : ''
  if (!title || title.length > MAX_TITLE) {
    throw new TypeError(`title: 1 to ${MAX_TITLE} characters`)
  }
  const { code } = value
  if (typeof code !== 'string' || !code.trim() || code.length > MAX_CODE) {
    throw new TypeError(`code: 1 to ${MAX_CODE} characters`)
  }
  return { title, code, needs: parseNeeds(value.needs) }
}
