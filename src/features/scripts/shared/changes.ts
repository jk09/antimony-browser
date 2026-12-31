// What a script may ask to change: checks the list a sealed page sends and puts it into words.
// Pure: no electron, Node or React imports.
import type { ChangeKind } from './definition'
import { parseAddress } from './requests'

export const MAX_CHANGES = 200
export const MAX_OPENED = 20
const MAX_NAME = 200
const MAX_NOTE = 500

/** One entry of `browser.change`; tabs are named without `@`. */
export type Change =
  | { do: 'open'; url: string }
  | { do: 'group'; tabs: string[]; folder: string }
  | { do: 'rename'; tab: string; name: string }
  | { do: 'move'; tab: string; position: number }
  | { do: 'close'; tab: string; page?: string }
  | { do: 'bookmark'; url: string; note: string }

/**
 * Text a script or a page wrote, for a question: one line, without characters that can't be seen or
 * that turn the text after them around.
 */
export const plain = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .trim()

function text(entry: Record<string, unknown>, key: string, max = MAX_NAME, empty = false): string {
  const value = entry[key]
  if (typeof value !== 'string' || value.length > max || (!empty && !plain(value))) {
    throw new TypeError(`${key} is text of ${empty ? 'at most' : '1 to'} ${max} characters`)
  }
  return plain(value)
}
const tabName = (value: string) => value.replace(/^@/, '')

function parseChange(value: unknown): Change {
  if (typeof value !== 'object' || value === null) throw new TypeError('it is not an object')
  const entry = value as Record<string, unknown>
  const kind = entry['do']
  switch (kind) {
    case 'open':
      return { do: kind, url: parseAddress(entry['url']) }
    case 'group': {
      const { tabs } = entry
      if (!Array.isArray(tabs) || tabs.length === 0 || tabs.length > MAX_CHANGES) {
        throw new TypeError('tabs is a list of tab names')
      }
      return {
        do: kind,
        tabs: tabs.map((tab: unknown) => tabName(text({ tab }, 'tab'))),
        folder: text(entry, 'folder', MAX_NAME, true),
      }
    }
    case 'rename':
      return { do: kind, tab: tabName(text(entry, 'tab')), name: text(entry, 'name') }
    case 'move': {
      const { position } = entry
      if (typeof position !== 'number' || !Number.isSafeInteger(position) || position < 1) {
        throw new TypeError('position is a whole number from 1')
      }
      return { do: kind, tab: tabName(text(entry, 'tab')), position }
    }
    case 'close': {
      const tab = tabName(text(entry, 'tab'))
      return { do: kind, tab, ...(entry['page'] !== undefined && { page: text(entry, 'page') }) }
    }
    case 'bookmark': {
      const note = entry['note'] === undefined ? '' : text(entry, 'note', MAX_NOTE, true)
      return { do: kind, url: parseAddress(entry['url']), note }
    }
    default:
      throw new TypeError('do is open, group, rename, move, close or bookmark')
  }
}

/** The whole list or, for one bad entry, a TypeError the script gets. */
export function parseChanges(value: unknown, declared: readonly ChangeKind[]): Change[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_CHANGES) {
    throw new TypeError(`change takes a list of 1 to ${MAX_CHANGES} changes`)
  }
  const changes = value.map((entry: unknown, index) => {
    try {
      const change = parseChange(entry)
      if (!declared.includes(change.do)) {
        throw new TypeError(`the script didn't declare ${change.do} in changes`)
      }
      return change
    } catch (error) {
      throw new TypeError(`Change ${index + 1}: ${error instanceof Error ? error.message : ''}`, {
        cause: error,
      })
    }
  })
  if (changes.filter((change) => change.do === 'open').length > MAX_OPENED) {
    throw new TypeError(`At most ${MAX_OPENED} pages can be opened at once`)
  }
  return changes
}

const counted = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** `close 4 tabs and open 2 pages` */
export function summarize(changes: readonly Change[]): string {
  const count = (test: (change: Change) => boolean) => changes.filter(test).length
  const closedPages = count((change) => change.do === 'close' && change.page !== undefined)
  const grouped = new Set(changes.flatMap((change) => (change.do === 'group' ? change.tabs : [])))
  const parts = (
    [
      ['close', count((change) => change.do === 'close') - closedPages, 'tab'],
      ['close', closedPages, 'page'],
      ['open', count((change) => change.do === 'open'), 'page'],
      ['group', grouped.size, 'tab'],
      ['rename', count((change) => change.do === 'rename'), 'tab'],
      ['move', count((change) => change.do === 'move'), 'tab'],
      ['bookmark', count((change) => change.do === 'bookmark'), 'page'],
    ] as const
  )
    .filter(([, n]) => n > 0)
    .map(([verb, n, noun]) => `${verb} ${counted(n, noun)}`)
  const last = parts.pop()!
  return parts.length > 0 ? `${parts.join(', ')} and ${last}` : last
}
