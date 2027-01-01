// The script that gives a clicked link a page view of its own. Self-contained: it is sent as source.

/** What follows the secret word in the features of the script's `window.open`. */
export const BACK = 'back'

/**
 * Watches for plain clicks on links that would replace this page, and asks for a new window with
 * `word` among its features instead: main makes that the next page of the same tab, and this one
 * is kept. Chromium sends the same request as for the link, and the new page gets a copy of the
 * session storage. Links the page handles itself, and scripts that click, are left alone.
 */
export function watchLinks({ word, back }: { word: string; back: string }): void {
  const withoutHash = (url: string) => url.split('#')[0]
  const named = (element: Element | null, name: string) => element?.getAttribute(name) ?? ''

  /** A button written as `history.back()`: the page before is in a view of its own. */
  const goesBack = (element: Element) => {
    const code = `${named(element.closest('[onclick]'), 'onclick')};${named(element.closest('a[href]'), 'href')}`
    return /(^|[\s;:.])history\s*\.\s*(back\s*\(\s*\)|go\s*\(\s*-1\s*\))/.test(code)
  }

  const follow = (event: MouseEvent) => {
    // Inside an open shadow root the target is its host.
    const element = event.composedPath().find((node) => node instanceof Element)
    if (!element) return
    if (history.length === 1 && goesBack(element)) {
      window.open('about:blank', '_blank', `popup=0,${word}=${back}`)
      return
    }
    const link = event
      .composedPath()
      .find((node): node is HTMLAnchorElement => node instanceof HTMLAnchorElement && !!node.href)
    if (event.defaultPrevented || !link || link.hasAttribute('download')) return
    const target =
      link.target || (document.querySelector<HTMLBaseElement>('base[target]')?.target ?? '')
    if (!/^(_self|_top|_parent)?$/i.test(target)) return
    if (!/^https?:$/.test(link.protocol)) return
    // A place in this page, or this page again.
    if (withoutHash(link.href) === withoutHash(location.href)) return
    const silent =
      link.relList.contains('noreferrer') ||
      /^(no-referrer|same-origin)$/.test(named(link, 'referrerpolicy').toLowerCase())
    event.preventDefault()
    const opened = window.open(
      link.href,
      '_blank',
      `popup=0,${word}=1${silent ? ',noreferrer' : ''}`,
    )
    // The next page has no hold on this one, as after any link.
    if (opened) opened.opener = null
  }

  addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted || event.button !== 0) return
      if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return
      // Added now, it runs after the page's own listeners, which may handle the click.
      addEventListener('click', follow, { once: true })
      // Not for a later click when the page stops this one on its way.
      setTimeout(() => removeEventListener('click', follow))
    },
    true,
  )
}
