// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BACK, watchLinks } from './link-script'

const opened = { opener: {} as unknown }
const open = vi.fn(() => opened)
vi.stubGlobal('open', open)
// Real clicks are trusted, which a test can't make: the script sees these as such.
const listen = window.addEventListener.bind(window)
vi.stubGlobal('addEventListener', (type: string, run: (event: Event) => void, options: never) => {
  const trusted = (event: Event) =>
    run(
      new Proxy(event, {
        get(target, key) {
          if (key === 'isTrusted') return true
          const value: unknown = Reflect.get(target, key, target)
          return typeof value === 'function' ? (value.bind(target) as unknown) : value
        },
      }),
    )
  listen(type, trusted, options)
})
watchLinks({ word: 'word', back: BACK })

/** Clicks the first element of `html`; returns whether the link was left to the page. */
const click = (html: string, options: MouseEventInit = {}) => {
  document.body.innerHTML = html
  const event = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    composed: true,
    ...options,
  })
  document.body.querySelector('[id=it], a, button')!.dispatchEvent(event)
  return !event.defaultPrevented
}

describe('watchLinks', () => {
  beforeEach(() => {
    open.mockClear()
    opened.opener = {}
  })

  it('opens a clicked link as a page without a hold on this one', () => {
    expect(click('<a href="https://a.example/x"><b id="it">A</b></a>')).toBe(false)
    expect(open).toHaveBeenCalledExactlyOnceWith('https://a.example/x', '_blank', 'popup=0,word=1')
    expect(opened.opener).toBeNull()
  })

  it('tells nobody where the click was when the link says so', () => {
    for (const how of ['rel="noreferrer"', 'referrerpolicy="no-referrer"']) {
      click(`<a href="https://a.example/" ${how}>A</a>`)
      expect(open).toHaveBeenLastCalledWith(
        'https://a.example/',
        '_blank',
        'popup=0,word=1,noreferrer',
      )
    }
  })

  it('leaves everything else to the page and to Chromium', () => {
    listen('click', (event) => {
      if ((event.target as Element).className === 'own') event.preventDefault()
    })
    click('<a class="own" href="https://a.example/">handled by the page</a>')
    for (const link of [
      '<a href="https://a.example/" target="_blank">new tab</a>',
      '<base target="_blank"><a href="https://a.example/">new tab</a>',
      '<a href="https://a.example/" download>file</a>',
      '<a href="mailto:a@b.example">mail</a>',
      '<a href="#part">part</a>',
      '<a>no address</a>',
      '<button>button</button>',
    ]) {
      click(link)
    }
    click('<a href="https://a.example/">A</a>', { ctrlKey: true })
    click('<a href="https://a.example/">A</a>', { button: 1 })
    expect(open).not.toHaveBeenCalled()
  })

  it('asks for the page before when a button is written to go back', () => {
    for (const button of [
      '<button onclick="window.history.back()">Back</button>',
      '<a href="javascript:history.go(-1)">Back</a>',
    ]) {
      click(button)
      expect(open).toHaveBeenLastCalledWith('about:blank', '_blank', 'popup=0,word=back')
    }
    click('<button onclick="false && myhistory.back()">Other</button>')
    expect(open).toHaveBeenCalledTimes(2)
  })
})
