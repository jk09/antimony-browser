import { Marked, type Token, type Tokens } from 'marked'

/** What an answer points at: written by the model, so nobody has checked that it exists. */
export type AnswerRef =
  | { kind: 'stack'; stack: string }
  /** `@stack/ref`, a page open in a stack. */
  | { kind: 'page'; stack: string; ref: string }
  /** A web address (http or https only). */
  | { kind: 'url'; url: string; title: string }

/** A line that is only a command, such as `/note bread recipe`; its words are not Markdown. */
export interface CommandToken {
  type: 'command'
  raw: string
  text: string
}

export type AnswerToken = Token | CommandToken

const COMMAND = /^ {0,3}(\/[a-z][\w-]*(?: [^\n]*)?)(?:\n|$)/i
const NEXT_COMMAND = /(^|\n) {0,3}\/[a-z][\w-]*(?: [^\n]*)?(?=\n|$)/i

const marked = new Marked({
  gfm: true,
  // A line break in an answer is meant as one.
  breaks: true,
  extensions: [
    {
      name: 'command',
      level: 'block',
      start(source) {
        const match = NEXT_COMMAND.exec(source)
        return match ? match.index + match[1]!.length : undefined
      },
      tokenizer(source) {
        const match = COMMAND.exec(source)
        return match ? { type: 'command', raw: match[0], text: match[1]!.trimEnd() } : undefined
      },
    },
  ],
})

/**
 * An answer's Markdown as tokens. Only the lexer of marked is used, never its HTML: the text can
 * carry words of web pages, so `ui/Answer.tsx` draws each token itself.
 */
export function parseAnswer(text: string): AnswerToken[] {
  try {
    return marked.lexer(text)
  } catch {
    // Nested beyond what the lexer takes: better unformatted than not shown.
    return [{ type: 'text', raw: text, text }]
  }
}

const NAME = '([a-z0-9-]+)(?:/([a-z0-9-]+))?'
const ONLY_MENTION = new RegExp(`^@${NAME}$`)
const MENTIONS = new RegExp(`(?<![\\w@/.-])@${NAME}(?![\\w@/-])`, 'g')

const mention = (stack: string, ref: string | undefined): AnswerRef =>
  ref === undefined ? { kind: 'stack', stack } : { kind: 'page', stack, ref }

/** The stack or page a text is the name of (`@stack`, `@stack/ref`), if it is nothing else. */
export function mentionIn(text: string): AnswerRef | null {
  const match = ONLY_MENTION.exec(text.trim())
  return match ? mention(match[1]!, match[2]) : null
}

/** A text cut at its `@stack`s and `@stack/ref`s. */
export function splitMentions(text: string): (string | { text: string; ref: AnswerRef })[] {
  const parts: (string | { text: string; ref: AnswerRef })[] = []
  let end = 0
  for (const match of text.matchAll(MENTIONS)) {
    if (match.index > end) parts.push(text.slice(end, match.index))
    parts.push({ text: match[0], ref: mention(match[1]!, match[2]) })
    end = match.index + match[0].length
  }
  if (end < text.length) parts.push(text.slice(end))
  return parts
}

/** Where a link leads: a stack, a page or a web address; null for anything else. */
export function linkRef(href: string, title: string): AnswerRef | null {
  const named = mentionIn(href)
  if (named) return named
  // The tools cut very long addresses short.
  if (href.endsWith('…')) return null
  try {
    const url = new URL(href)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return { kind: 'url', url: url.href, title: title.trim() || url.href }
  } catch {
    return null
  }
}

/** The words of tokens, without their formatting. */
export function plainText(tokens: AnswerToken[]): string {
  return tokens
    .map((token) => {
      const inner = 'tokens' in token ? token.tokens : undefined
      return inner && inner.length > 0 ? plainText(inner) : 'text' in token ? token.text : ''
    })
    .join('')
}

function* refsIn(tokens: AnswerToken[]): Generator<AnswerRef> {
  for (const token of tokens) {
    if (token.type === 'link') {
      const link = token as Tokens.Link
      const ref = linkRef(link.href, plainText(link.tokens))
      if (ref) yield ref
    } else if (token.type === 'codespan') {
      const ref = mentionIn((token as Tokens.Codespan).text)
      if (ref) yield ref
    } else if (token.type === 'list') {
      for (const item of (token as Tokens.List).items) yield* refsIn(item.tokens)
    } else if (token.type === 'table') {
      const table = token as Tokens.Table
      for (const cell of [table.header, ...table.rows].flat()) yield* refsIn(cell.tokens)
    } else if ('tokens' in token && token.tokens) {
      yield* refsIn(token.tokens)
    } else if (token.type === 'text') {
      for (const part of splitMentions((token as Tokens.Text).text)) {
        if (typeof part !== 'string') yield part.ref
      }
    }
  }
}

const keyOf = (ref: AnswerRef) =>
  ref.kind === 'url' ? ref.url : ref.kind === 'page' ? `@${ref.stack}/${ref.ref}` : `@${ref.stack}`

/** The stacks, pages and web addresses an answer names, in reading order, each once. */
export function answerRefs(text: string): AnswerRef[] {
  const found = new Map<string, AnswerRef>()
  for (const ref of refsIn(parseAnswer(text))) {
    if (!found.has(keyOf(ref))) found.set(keyOf(ref), ref)
  }
  return [...found.values()]
}
