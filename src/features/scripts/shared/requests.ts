// Checks what comes out of a sealed page. All of it is written by a script the model wrote, so it is
// as untrusted as IPC arguments. Pure: no electron, Node or React imports.
import type { ScriptNeeds } from './definition'

const DAY_MS = 24 * 60 * 60 * 1000
/** Clocks and the moment a script asks differ a little from when the run started. */
const LEEWAY_MS = 60_000
const MAX_URL = 8192
/** Requests taken from a page in one go; more are a flood. */
export const MAX_REQUESTS = 1000

/** One entry of the page's queue, as far as it could be read. */
export interface Request {
  id: number
  name: string
  args: Record<string, unknown>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The queue a page handed out; throws a TypeError if it isn't one (the script broke its own bridge). */
export function parseRequests(value: unknown): Request[] {
  if (!Array.isArray(value) || value.length > MAX_REQUESTS) {
    throw new TypeError('The script broke the connection with the browser.')
  }
  return value.map((item: unknown) => {
    if (
      !isRecord(item) ||
      typeof item['id'] !== 'number' ||
      !Number.isSafeInteger(item['id']) ||
      typeof item['name'] !== 'string'
    ) {
      throw new TypeError('The script broke the connection with the browser.')
    }
    const { id, name, args } = item
    return { id, name, args: isRecord(args) ? args : {} }
  })
}

/** Throws a TypeError unless the script declared `need`. */
export function checkDeclared(needs: ScriptNeeds, need: 'bookmarks' | 'tabs' | 'page'): void {
  if (!needs[need]) throw new TypeError(`The script didn't declare ${need} in needs.`)
}

const moment = (name: string, value: unknown): number => {
  const at = typeof value === 'string' ? Date.parse(value) : value
  if (typeof at !== 'number' || !Number.isFinite(at)) {
    throw new TypeError(`${name} is a time in milliseconds or an ISO date`)
  }
  return at
}

/**
 * The period `browser.history.visits` asks for: `{ days }`, `{ from, to? }` or nothing (all that was
 * declared). Throws a TypeError for more than the script declared.
 */
export function parsePeriod(
  needs: ScriptNeeds,
  args: Record<string, unknown>,
  now: number,
): { from: number; to: number } {
  const { history } = needs
  if (history === null) throw new TypeError("The script didn't declare history:<days> in needs.")
  const oldest = history === 'all' ? 0 : now - history * DAY_MS
  const { days, from, to } = args
  if (days !== undefined && (from !== undefined || to !== undefined)) {
    throw new TypeError('Give either days, or from and to.')
  }
  if (days !== undefined && (typeof days !== 'number' || !(days > 0))) {
    throw new TypeError('days is a number above 0')
  }
  const start =
    typeof days === 'number'
      ? now - days * DAY_MS
      : from === undefined
        ? oldest
        : moment('from', from)
  const end = to === undefined ? now : moment('to', to)
  if (start < oldest - LEEWAY_MS) {
    throw new TypeError(`The script declared history:${history}, so it can't read further back.`)
  }
  if (end < start) throw new TypeError('from lies after to')
  return { from: Math.max(0, start), to: end }
}

/** The http(s) address in `value`, as `new URL` writes it; throws a TypeError otherwise. */
export function parseAddress(value: unknown): string {
  if (typeof value === 'string' && value.length <= MAX_URL) {
    try {
      const url = new URL(value)
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.href
    } catch {
      // Not an address.
    }
  }
  throw new TypeError('That is not an http(s) address.')
}

/** The text of an error the script reported, short enough for a line and for the model. */
export function errorText(value: unknown): string {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
  return text ? text.slice(0, 500) : 'The script failed without saying why.'
}
