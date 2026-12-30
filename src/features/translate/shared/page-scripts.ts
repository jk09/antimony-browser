/// <reference lib="dom" />
// Fixed scripts run in the page's isolated world 1006. Each is serialized with toString() and
// called with JSON arguments, so it must not reference anything outside its own body.

/** The text of one text node; `keep`: shown to the model for context, never changed (code, names). */
export interface PassagePart {
  id: number
  text: string
  keep: boolean
}

/** Text that belongs together (a paragraph, a heading, a cell), split where links and the like are. */
export type Passage = PassagePart[]

export interface Collected {
  /** What is in or below the view first, then what is above it. */
  passages: Passage[]
  /** The page has more than `maxChars` of text left to translate. */
  more: boolean
  /** Text nodes that already are in this language from an earlier run. */
  done: number
}

/** What the scripts keep in the isolated world: which text was changed, and from what. */
interface Translation {
  /** The run whose answers are awaited; '' for none. */
  run: string
  pending: Map<number, { node: Text; before: string; original: string; lines: boolean }>
  done: Map<Text, { original: string; translated: string; language: string }>
}
type World = typeof globalThis & { antimonyTranslation?: Translation }

/** The page's text that is still to be translated into `language`, always from the original. */
export function collectText(args: { run: string; language: string; maxChars: number }): Collected {
  const world = globalThis as World
  const state = (world.antimonyTranslation ??= { run: '', pending: new Map(), done: new Map() })
  state.run = args.run
  state.pending.clear()

  const NEVER = new Set(
    'script style noscript template head textarea select option datalist pre math canvas object iframe audio video'.split(
      ' ',
    ),
  )
  const KEEP = new Set(['code', 'kbd', 'samp', 'var'])
  const language = args.language.toLowerCase()

  interface Piece {
    node: Text
    original: string
    text: string
    keep: boolean
    done: boolean
    lines: boolean
  }
  const groups: Piece[][] = []
  let group: Piece[] = []
  const flush = () => {
    if (group.some((piece) => !piece.keep && /\p{L}/u.test(piece.text))) groups.push(group)
    group = []
  }
  const read = (node: Text, style: CSSStyleDeclaration, keep: boolean) => {
    const entry = state.done.get(node)
    const ours = entry !== undefined && entry.translated === node.data
    const original = ours ? entry.original : node.data
    const lines = /^(pre|break-spaces)/.test(style.whiteSpace)
    const text = (lines ? original.replace(/\r?\n/g, ' ⏎ ') : original).replace(/\s+/g, ' ')
    if (!original.trim()) {
      // White space between two elements still separates words.
      const last = group.at(-1)
      if (last && text && !last.text.endsWith(' ')) last.text += ' '
      return
    }
    group.push({ node, original, text, keep, done: ours && entry.language === language, lines })
  }
  const walk = (element: Element | ShadowRoot, style: CSSStyleDeclaration, keep: boolean) => {
    for (const child of Array.from(element.childNodes)) {
      if (child instanceof Text) {
        if (style.visibility === 'visible' || !style.visibility) read(child, style, keep)
        continue
      }
      if (!(child instanceof Element)) continue
      const tag = child.localName.toLowerCase()
      if (tag === 'svg') continue
      const own = getComputedStyle(child)
      if (own.display === 'none') continue
      const inline = /^(inline$|contents|ruby)/.test(own.display) && tag !== 'br'
      if (!inline) flush()
      // What is being written belongs to the user.
      const editable = /^(|true|plaintext-only)$/i.test(
        child.getAttribute('contenteditable') ?? 'no',
      )
      if (!NEVER.has(tag) && !editable) {
        const kept =
          keep ||
          KEEP.has(tag) ||
          child.getAttribute('translate') === 'no' ||
          child.classList.contains('notranslate')
        if (child.shadowRoot) walk(child.shadowRoot, own, kept)
        walk(child, own, kept)
      }
      if (!inline) flush()
    }
  }
  if (document.body) walk(document.body, getComputedStyle(document.body), false)
  flush()

  let done = 0
  const left = groups.filter((pieces) => {
    const own = pieces.filter((piece) => !piece.keep)
    if (!own.every((piece) => piece.done)) return true
    done += own.length
    return false
  })
  const above = (pieces: Piece[]) =>
    (pieces[0]!.node.parentElement?.getBoundingClientRect().bottom ?? 0) < 0
  const ordered = [...left.filter((g) => !above(g)), ...left.filter(above)]

  const passages: Passage[] = []
  let id = 0
  let chars = 0
  for (const pieces of ordered) {
    if (chars >= args.maxChars) break
    passages.push(
      pieces.map(({ node, original, text, keep, lines }) => {
        id++
        chars += text.length
        if (!keep) state.pending.set(id, { node, before: node.data, original, lines })
        return { id, text, keep }
      }),
    )
  }
  return { passages, more: passages.length < ordered.length, done }
}

/**
 * Puts translated text into the text nodes `collectText` found; the elements stay as they are.
 * Text the page changed meanwhile is left alone. Null if the page is no longer the one of `run`.
 */
export function applyText(args: {
  run: string
  language: string
  texts: { id: number; text: string }[]
}): number | null {
  const state = (globalThis as World).antimonyTranslation
  if (!state || state.run !== args.run) return null
  let applied = 0
  for (const { id, text } of args.texts) {
    const found = state.pending.get(id)
    if (!found) continue
    state.pending.delete(id)
    const { node, before, original, lines } = found
    if (!node.isConnected || node.data !== before) continue
    const lead = /^\s*/.exec(original)![0] || (/^\s/.test(text) ? ' ' : '')
    const trail = /\s*$/.exec(original)![0] || (/\s$/.test(text) ? ' ' : '')
    const words = lines ? text.trim().replace(/\s*⏎\s*/g, '\n') : text.trim()
    const translated = lead + words + trail
    node.data = translated
    state.done.set(node, { original, translated, language: args.language.toLowerCase() })
    applied++
  }
  return applied
}

/**
 * Gives the document a second entry in the session history, `to`, for the translation: going back
 * from it is going back to the original. False if the page is no longer the one of `run`.
 */
export function openTranslation(args: { run: string; from: string; to: string }): boolean {
  const state = (globalThis as World).antimonyTranslation
  if (state?.run !== args.run || location.href !== args.from) return false
  history.pushState(history.state, '', args.to)
  return true
}

/** Names the entry of a translated page again, after a link to a part of it dropped the mark. */
export function markEntry(args: { from: string; to: string }): void {
  if (location.href === args.from) history.replaceState(history.state, '', args.to)
}

/** Puts the original text back; how many text nodes that changed. */
export function restoreText(_args: null): number {
  const state = (globalThis as World).antimonyTranslation
  if (!state) return 0
  let restored = 0
  for (const [node, { original, translated }] of state.done) {
    if (node.data !== translated) continue
    node.data = original
    restored++
  }
  state.run = ''
  state.pending.clear()
  state.done.clear()
  return restored
}

/** The JavaScript source that calls `script` with `args` (JSON only), for executeJavaScript. */
export function scriptSource<A>(script: (args: A) => unknown, args: A): string {
  return `(${script.toString()})(${JSON.stringify(args)})`
}
