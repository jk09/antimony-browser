import { randomUUID } from 'node:crypto'
import type { WebContents } from 'electron'
import type { MainContext } from '../../app/main/features'
import { browserLanguage } from '../../app/main/language'
import { complete, provideTranslator } from '../agent/main'
import { batches, parseTranslation, translatePrompt, translateSystem } from './main/model'
import {
  applyText,
  collectText,
  restoreText,
  scriptSource,
  type Collected,
  type Passage,
} from './shared/page-scripts'

/** Isolated world of the translation's page scripts: the page's own scripts can't see it. */
const WORLD_ID = 1006
/** Text translated in one run; the next run goes on from there. */
const MAX_CHARS = 60_000
const BATCH_CHARS = 3000
const BATCH_PASSAGES = 60
const PARALLEL_REQUESTS = 4
const MODEL_TIMEOUT_MS = 120_000

/** The word that brings the original text back instead of a language. */
const ORIGINAL = 'original'
const PAGE_CHANGED = 'The page changed before its translation was finished.'

/** The language typed (`to Slovak` too), the browser's own for none; throws for anything else. */
export function parseLanguage(typed: string): string {
  const language = typed.trim().replace(/^(in)?to\s+/i, '')
  if (!language) return browserLanguage()
  if (!/^\p{L}[\p{L}\p{M} ()'-]{0,39}$/u.test(language)) {
    throw new Error('Type a language, for example /translate German.')
  }
  return language
}

/** What the page script answered, checked: it ran in the page's renderer. */
export function parseCollected(value: unknown): Collected | null {
  if (typeof value !== 'object' || value === null) return null
  const { passages, more, done } = value as Record<string, unknown>
  if (!Array.isArray(passages) || typeof more !== 'boolean' || typeof done !== 'number') return null
  const valid = passages.every(
    (parts) =>
      Array.isArray(parts) &&
      parts.length > 0 &&
      parts.every(
        (part: unknown) =>
          typeof part === 'object' &&
          part !== null &&
          Number.isInteger((part as Record<string, unknown>)['id']) &&
          typeof (part as Record<string, unknown>)['text'] === 'string' &&
          typeof (part as Record<string, unknown>)['keep'] === 'boolean',
      ),
  )
  return valid ? { passages: passages as Passage[], more, done } : null
}

const run = <A>(contents: WebContents, script: (args: A) => unknown, args: A): Promise<unknown> =>
  contents.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code: scriptSource(script, args) }])

async function translate(
  contents: WebContents | null,
  typed: string,
  stopped: AbortSignal = new AbortController().signal,
): Promise<string> {
  if (!contents || contents.isDestroyed()) throw new Error('No page is loaded.')
  if (typed.trim().toLowerCase() === ORIGINAL) {
    const restored = await run(contents, restoreText, null)
    return restored ? 'The page shows its original text again.' : 'The page is not translated.'
  }
  const language = parseLanguage(typed)
  const id = randomUUID()
  const collected = parseCollected(
    await run(contents, collectText, { run: id, language, maxChars: MAX_CHARS }),
  )
  if (!collected) throw new Error('This page’s text couldn’t be read.')
  if (collected.passages.length === 0) {
    if (collected.done > 0) return `The page already is translated into ${language}.`
    throw new Error('There is no text to translate on this page.')
  }

  // One failed request ends the others too: they would most likely fail the same way.
  const failed = new AbortController()
  const signal = AbortSignal.any([stopped, failed.signal])
  const queue = batches(collected.passages, BATCH_CHARS, BATCH_PASSAGES).map((passages) => ({
    passages,
    again: false,
  }))
  let translated = 0
  let kept = 0
  const request = async ({ passages, again }: (typeof queue)[number]) => {
    const timeout = AbortSignal.timeout(MODEL_TIMEOUT_MS)
    let answer: string
    try {
      const { text } = await complete({
        system: translateSystem(language),
        text: translatePrompt(passages),
        signal: AbortSignal.any([signal, timeout]),
      })
      answer = text
    } catch (error) {
      if (timeout.aborted) throw new Error('The model took too long to answer.', { cause: error })
      throw error
    }
    signal.throwIfAborted()
    const { texts, missing } = parseTranslation(answer, passages)
    if (contents.isDestroyed()) throw new Error(PAGE_CHANGED)
    const applied = await run(contents, applyText, { run: id, language, texts })
    if (typeof applied !== 'number') throw new Error(PAGE_CHANGED)
    translated += applied
    if (missing.length === 0) return
    if (again) kept += missing.length
    // Once more, each part by itself: without marks there is nothing to misplace.
    else {
      const parts = missing.flat().filter((part) => !part.keep && /\p{L}/u.test(part.text))
      const single = parts.map((part) => [part])
      for (const batch of batches(single, BATCH_CHARS, BATCH_PASSAGES)) {
        queue.push({ passages: batch, again: true })
      }
    }
  }
  const worker = async () => {
    for (let batch = queue.shift(); batch; batch = queue.shift()) await request(batch)
  }
  try {
    await Promise.all(Array.from({ length: PARALLEL_REQUESTS }, worker))
  } catch (error) {
    failed.abort()
    if (stopped.aborted || translated === 0) throw error
    const reason = error instanceof Error ? error.message : String(error)
    if (reason === PAGE_CHANGED) throw error
    throw new Error(`Only a part of the page is translated: ${reason}`, { cause: error })
  }
  if (translated === 0) throw new Error('The model returned no translation.')
  return [
    `Translated into ${language}. /translate ${ORIGINAL} brings the original text back.`,
    collected.more && 'The page is long: the same command again translates the next part.',
    kept > 0 && `${kept} ${kept === 1 ? 'text' : 'texts'} could not be translated.`,
  ]
    .filter(Boolean)
    .join(' ')
}

export function register(_ctx: MainContext): void {
  provideTranslator(translate)
}
