import { randomUUID } from 'node:crypto'
import { app, type WebContents } from 'electron'
import type { MainContext } from '../../app/main/features'
import { browserLanguage } from '../../app/main/language'
import {
  originalUrl,
  sameDocument,
  translatedUrl,
  translationIn,
} from '../../shared/translated-url'
import { complete, provideTranslator } from '../agent/main'
import { getTabs } from '../navigation/main'
import { TranslationCache } from './main/cache'
import { batches, parseTranslation, translatePrompt, translateSystem } from './main/model'
import {
  applyText,
  collectText,
  markEntry,
  openTranslation,
  restoreText,
  scriptSource,
  type Collected,
  type Passage,
} from './shared/page-scripts'

/** Isolated world of the translation's page scripts: the page's own scripts can't see it. */
const WORLD_ID = 1006
/** Text read from a page at once; far more than one run translates. */
const MAX_READ = 1_000_000
/** Text translated in one run; the next run goes on from there. */
const MAX_BATCHES = 20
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

const same = (a: string | null | undefined, b: string | null | undefined) =>
  a != null && b != null && a.toLowerCase() === b.toLowerCase()

/** What was translated since the start, to show a translated page again without the model. */
let cache = new TranslationCache()
/** The pages being translated, and into what. */
const working = new Map<WebContents, string>()

/** Reads the page's text still to translate and puts in what is known already. */
async function begin(contents: WebContents, id: string, language: string) {
  const collected = parseCollected(
    await run(contents, collectText, { run: id, language, maxChars: MAX_READ }),
  )
  return collected && { ...collected, ...cache.known(language, collected.passages) }
}

/** Goes to the original of a translated page: the entry it was translated from, else its address. */
function showOriginal(contents: WebContents): boolean {
  const url = contents.getURL()
  const tabs = getTabs()
  const tab = tabs?.idOf(contents) ?? null
  if (translationIn(url) === null || !tabs || tab === null) return false
  const history = tabs.entries(tab)
  const index = history
    ? history.urls
        .slice(0, history.index)
        .findLastIndex((entry) => sameDocument(entry, url) && translationIn(entry) === null)
    : -1
  if (index >= 0) tabs.goToIndex(tab, index)
  else tabs.load(tab, originalUrl(url), 'assistant')
  return true
}

async function translate(
  contents: WebContents | null,
  typed: string,
  stopped: AbortSignal = new AbortController().signal,
): Promise<string> {
  if (!contents || contents.isDestroyed()) throw new Error('No page is loaded.')
  if (typed.trim().toLowerCase() === ORIGINAL) {
    return showOriginal(contents) ? 'This is the original page.' : 'This page is not translated.'
  }
  const language = parseLanguage(typed)
  working.set(contents, language)
  try {
    return await translateInto(contents, language, stopped)
  } finally {
    working.delete(contents)
  }
}

async function translateInto(
  contents: WebContents,
  language: string,
  stopped: AbortSignal,
): Promise<string> {
  const id = randomUUID()
  const from = contents.getURL()
  const here = same(translationIn(from), language)
  const page = await begin(contents, id, language)
  if (!page) throw new Error('This page’s text couldn’t be read.')
  if (page.passages.length === 0) {
    if (here && page.done > 0) return `This page already is translated into ${language}.`
    throw new Error('There is no text to translate on this page.')
  }

  // The translation gets its page with its first text, so a run that fails leaves none behind.
  let opened: Promise<unknown> | null = here ? Promise.resolve(true) : null
  let translated = 0
  const put = async (texts: { id: number; text: string }[]) => {
    if (texts.length === 0) return
    if (contents.isDestroyed()) throw new Error(PAGE_CHANGED)
    opened ??= run(contents, openTranslation, { run: id, from, to: translatedUrl(from, language) })
    if ((await opened) !== true) throw new Error(PAGE_CHANGED)
    const applied = await run(contents, applyText, { run: id, language, texts })
    if (typeof applied !== 'number') throw new Error(PAGE_CHANGED)
    translated += applied
  }
  await put(page.texts)

  // One failed request ends the others too: they would most likely fail the same way.
  const failed = new AbortController()
  const signal = AbortSignal.any([stopped, failed.signal])
  const all = batches(page.unknown, BATCH_CHARS, BATCH_PASSAGES)
  const now = all.slice(0, MAX_BATCHES)
  const queue = now.map((passages) => ({ passages, again: false }))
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
    cache.add(language, passages, texts)
    await put(texts)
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
    `Translated into ${language}.`,
    !here && 'The translation is a page of its own: go back for the original.',
    (all.length > now.length || page.more) &&
      'The page is long: the same command again translates the next part.',
    kept > 0 && `${kept} ${kept === 1 ? 'text' : 'texts'} could not be translated.`,
  ]
    .filter(Boolean)
    .join(' ')
}

/** Where a page was after its last navigation. */
interface Place {
  url: string
  index: number
}

export function register({ browsingSession }: MainContext): void {
  cache = new TranslationCache()
  provideTranslator(translate)

  // A translated page and its original are one document at two addresses: which text it shows
  // follows the address, when the user goes back, forward, or reloads.
  app.on('web-contents-created', (_event, contents) => {
    if (contents.session !== browsingSession) return
    let place: Place = { url: '', index: -1 }
    let changed = false
    const follow = async () => {
      if (contents.isDestroyed()) return
      const language = translationIn(contents.getURL())
      if (language === null) {
        if (!changed) return
        changed = false
        await run(contents, restoreText, null)
        return
      }
      changed = true
      // The run puts its texts in itself.
      if (same(working.get(contents), language)) return
      const id = randomUUID()
      // Only what is known: an address alone, which any page can link to, asks no model.
      const page = await begin(contents, id, language)
      if (page && page.texts.length > 0) {
        await run(contents, applyText, { run: id, language, texts: page.texts })
      }
    }
    const update = () =>
      void follow().catch((error: unknown) => {
        // The page went away meanwhile.
        console.warn('Could not show the page’s translation', error)
      })
    const arrive = (url: string): Place => {
      const before = place
      place = { url, index: contents.navigationHistory.getActiveIndex() }
      return before
    }
    contents.on('did-navigate', (_navigated, url) => {
      arrive(url)
      update()
    })
    contents.on('did-navigate-in-page', (_navigated, url, isMainFrame) => {
      if (!isMainFrame) return
      const before = arrive(url)
      const language = translationIn(before.url)
      const onward = place.index >= before.index
      if (language && onward && !translationIn(url) && sameDocument(before.url, url)) {
        // A link to a part of the translated page: still the translation.
        const to = translatedUrl(url, language)
        place.url = to
        run(contents, markEntry, { from: url, to }).catch(() => {})
        return
      }
      update()
    })
    contents.on('dom-ready', update)
    contents.on('did-stop-loading', update)
  })
}
