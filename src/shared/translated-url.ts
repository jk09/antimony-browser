// A translated page is the page itself at the same address with a mark in the fragment
// (`#translated=Slovak`), which no server sees: so it has a place of its own in the tab's session
// history and in the stack, also after a restart.

const MARK = /(?:^|[#&])translated=([^&#]+)$/

const split = (url: string): [page: string, fragment: string] => {
  const at = url.indexOf('#')
  return at < 0 ? [url, ''] : [url.slice(0, at), url.slice(at + 1)]
}

/** The language a page's address says it is translated into, or null for an original. */
export function translationIn(url: string): string | null {
  const mark = MARK.exec(split(url)[1])
  if (!mark) return null
  try {
    return decodeURIComponent(mark[1]!)
  } catch {
    return null
  }
}

/** The address of the original of a translated page; any other address as it is. */
export function originalUrl(url: string): string {
  if (translationIn(url) === null) return url
  const [page, fragment] = split(url)
  const rest = fragment.replace(MARK, '')
  return rest ? `${page}#${rest}` : page
}

/** The address of the page's translation into `language`. */
export function translatedUrl(url: string, language: string): string {
  const [page, fragment] = split(originalUrl(url))
  return `${page}#${fragment ? `${fragment}&` : ''}translated=${encodeURIComponent(language)}`
}

/** Equal but for the fragment: the same document, translated or not. */
export const sameDocument = (a: string, b: string) => split(a)[0] === split(b)[0]
