// Decides, without any network call, what a submitted prompt means.
import { specialPageHint } from '../../../shared/special-page'

export type Classified =
  | { kind: 'empty' }
  /** `/name rest…`; name is '' when the text after / can't be a command's or a tool's name. */
  | { kind: 'command'; name: string; args: string }
  | { kind: 'url'; url: string }
  /** Another browser's internal page (`chrome://settings`): what to use instead. */
  | { kind: 'special'; hint: string }
  | { kind: 'query'; text: string }

export interface ClassifyOptions {
  hasAttachments: boolean
  /** navigation's parser: typed text → http(s) URL or null. */
  toUrl: (text: string) => string | null
}

/**
 * In order: `/command`, `?` forces a model query, URL-like text (without attachments) navigates,
 * another browser's internal address gets a hint, and
 * everything else goes to the model.
 */
export function classify(input: string, { hasAttachments, toUrl }: ClassifyOptions): Classified {
  const text = input.trim()
  if (!text && !hasAttachments) return { kind: 'empty' }
  if (text.startsWith('/')) {
    const match = /^\/([a-z][a-z0-9_-]*)(?:\s+([\s\S]*))?$/i.exec(text)
    return match
      ? { kind: 'command', name: match[1]!.toLowerCase(), args: (match[2] ?? '').trim() }
      : { kind: 'command', name: '', args: text.slice(1).trim() }
  }
  if (text.startsWith('?')) return { kind: 'query', text: text.slice(1).trim() }
  if (!hasAttachments) {
    const hint = specialPageHint(text)
    if (hint !== null) return { kind: 'special', hint }
    const url = toUrl(text)
    if (url !== null) return { kind: 'url', url }
  }
  return { kind: 'query', text }
}
