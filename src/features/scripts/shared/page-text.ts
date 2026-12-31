/// <reference lib="dom" />
/** What `browser.page.read()` gives of a web page. */
export interface PageText {
  /** The page has a password or card field: nothing of it is given out. */
  sensitive: boolean
  url: string
  title: string
  text: string
  links: { url: string; text: string }[]
}

/**
 * Reads the shown page for a script. Self-contained: it is serialized with toString and runs in an
 * isolated world of the page. It is ours; the model's code never runs in a web page.
 */
export function readForScript(args: { maxText: number; maxLinks: number }): PageText {
  const sensitive = Array.from(document.querySelectorAll('input')).some((input) => {
    const autocomplete = (input.getAttribute('autocomplete') ?? '').toLowerCase()
    return (
      input.type === 'password' ||
      /(^|\s)(cc-[a-z-]+|current-password|new-password)(\s|$)/.test(autocomplete)
    )
  })
  if (sensitive) return { sensitive, url: '', title: '', text: '', links: [] }
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'))
    .filter((link) => /^https?:/.test(link.href))
    .slice(0, args.maxLinks)
    .map((link) => ({
      url: link.href,
      text: (link.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 300),
    }))
  return {
    sensitive,
    url: location.href,
    title: document.title,
    text: (document.body?.innerText ?? '').slice(0, args.maxText),
    links,
  }
}

/** JavaScript that calls `script` with `args`. */
export function scriptSource<A>(script: (args: A) => unknown, args: A): string {
  return `(${script.toString()})(${JSON.stringify(args)})`
}
