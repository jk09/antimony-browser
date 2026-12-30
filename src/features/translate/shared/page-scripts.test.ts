// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  applyText,
  collectText,
  markEntry,
  openTranslation,
  restoreText,
  type Collected,
} from './page-scripts'

const collect = (language = 'Slovak', maxChars = 10_000, run = 'r1') =>
  collectText({ run, language, maxChars })
const read = ({ passages }: Collected) =>
  passages.map((parts) => parts.map((part) => (part.keep ? `{${part.text}}` : part.text)).join('|'))
/** Translates every part by upper case. */
const shout = ({ passages }: Collected, language = 'Slovak', run = 'r1') =>
  applyText({
    run,
    language,
    texts: passages.flat().map(({ id, text }) => ({ id, text: text.trim().toUpperCase() })),
  })

beforeEach(() => {
  delete (globalThis as { antimonyTranslation?: unknown }).antimonyTranslation
  document.body.innerHTML = `
    <h1>Lions</h1>
    <p>Lions <a href="/sleep"><b>sleep</b> a lot</a>.
       Run <code>roar()</code> now.</p>
    <ul><li>One</li><li>Two<br>Three</li><li>42</li></ul>
    <pre>const x = 1</pre><script>var secret</script><style>p {}</style>
    <p style="display: none">Hidden</p><p style="visibility: hidden">Invisible</p>
    <p translate="no">Antimony</p><div contenteditable>My draft</div>
    <textarea>Typed</textarea><select><option>Choice</option></select>`
})

describe('collectText', () => {
  it('groups the visible text by paragraph, split at inline elements, code kept', () => {
    const found = collect()
    expect(read(found)).toEqual([
      'Lions',
      'Lions |sleep| a lot|. Run |{roar()}| now.',
      'One',
      'Two',
      'Three',
    ])
    expect(found).toMatchObject({ more: false, done: 0 })
  })

  it('reads open shadow roots', () => {
    document.body.innerHTML = '<div id="host"></div>'
    document.querySelector('#host')!.attachShadow({ mode: 'open' }).innerHTML = '<p>Inside</p>'
    expect(read(collect())).toEqual(['Inside'])
  })

  it('stops at the limit, and the next run goes on from there', () => {
    const first = collect('Slovak', 5)
    expect(read(first)).toEqual(['Lions'])
    expect(first.more).toBe(true)
    shout(first)
    expect(read(collect('slovak'))[0]).toContain('sleep')
  })
})

describe('applyText and restoreText', () => {
  it('changes only text, keeps the elements and the space around words, and restores it', () => {
    const before = document.body.innerHTML
    const link = document.querySelector('a')
    expect(shout(collect())).toBe(9)
    expect(document.querySelector('a')).toBe(link)
    expect(document.querySelector('p')!.textContent!.replace(/\s+/g, ' ')).toBe(
      'Lions SLEEP A LOT. RUN roar() NOW.'.replace('Lions', 'LIONS'),
    )
    expect(document.querySelector('pre')!.textContent).toBe('const x = 1')
    expect(collect()).toMatchObject({ passages: [], done: 9 })
    expect(restoreText(null)).toBe(9)
    expect(document.body.innerHTML).toBe(before)
    expect(restoreText(null)).toBe(0)
  })

  it('translates into another language from the original text', () => {
    shout(collect())
    const again = collect('German')
    expect(read(again)[0]).toBe('Lions')
    shout(again, 'German')
    restoreText(null)
    expect(document.querySelector('h1')!.textContent).toBe('Lions')
  })

  it('leaves alone what the page changed meanwhile, and answers of an earlier run', () => {
    const found = collect()
    document.querySelector('h1')!.firstChild!.nodeValue = 'News'
    document.querySelector('li')!.remove()
    expect(shout(found)).toBe(7)
    expect(document.querySelector('h1')!.textContent).toBe('News')
    collect('Slovak', 100, 'r2')
    expect(shout(found, 'Slovak', 'r1')).toBeNull()
  })

  it('puts translated text in as text, never as elements', () => {
    const { id } = collect().passages[0]![0]!
    const text = '<img src=x onerror=alert(1)>'
    applyText({ run: 'r1', language: 'Slovak', texts: [{ id, text }] })
    expect(document.querySelector('h1')!.children).toHaveLength(0)
    expect(document.querySelector('h1')!.textContent).toBe(text)
  })

  it('keeps the lines of text shown with its line breaks', () => {
    document.body.innerHTML = '<p style="white-space: pre-wrap">One\nTwo</p>'
    const found = collect()
    expect(read(found)).toEqual(['One ⏎ Two'])
    shout(found)
    expect(document.querySelector('p')!.textContent).toBe('ONE\nTWO')
  })
})

describe('the entry of the translation', () => {
  it('opens for the page of the run only, and keeps the page’s state', () => {
    history.replaceState({ page: 1 }, '', '/lions')
    const from = location.href
    const to = `${from}#translated=Slovak`
    collect()
    expect(openTranslation({ run: 'other', from, to })).toBe(false)
    expect(openTranslation({ run: 'r1', from: `${from}#part`, to })).toBe(false)
    const entries = history.length
    expect(openTranslation({ run: 'r1', from, to })).toBe(true)
    expect(history.length).toBe(entries + 1)
    expect(location.href).toBe(to)
    expect(history.state).toEqual({ page: 1 })
    markEntry({ from: to, to: `${from}#part&translated=Slovak` })
    expect(history.length).toBe(entries + 1)
    expect(location.hash).toBe('#part&translated=Slovak')
  })
})
