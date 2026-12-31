// Which pages are a search engine's. Pure: no electron, Node or React imports.

/** Search engines by host, without `www.`; Google and Yahoo have one per country. */
const ENGINES =
  /^((cn\.)?bing\.com|google\.(com?\.)?[a-z]{2,3}|((html|lite)\.)?duckduckgo\.com|ecosia\.org|search\.brave\.com|startpage\.com|qwant\.com|kagi\.com|([a-z]{2}\.)?search\.yahoo\.com|search\.yahoo\.co\.jp|search\.seznam\.cz|yandex\.(com|ru)|baidu\.com|perplexity\.ai)$/

/**
 * Their start and results pages, and the addresses results lead through on their way out. What else
 * they have (maps, translate, mail) is a page like any other.
 */
const SEARCHES =
  /^\/($|(search|images|videos|shop|news|url|webhp|imghp|aclk|aclick|ck|html|lite|sp|do|s|l)(\/|$))/

/** What addresses call a search; the rest mean something else on other sites. */
const QUERY_KEYS = ['q', 'query', 'search']
const ENGINE_KEYS = [...QUERY_KEYS, 'p', 'text', 'wd']

const parsed = (url: string) => {
  try {
    return new URL(url)
  } catch {
    return null
  }
}
const siteOf = (url: URL) => url.host.replace(/^www\./, '')

/** What the address of a search page searches for, or ''. */
export function searchedFor(url: string, keys = ENGINE_KEYS): string {
  const query = parsed(url)?.searchParams
  return keys.map((key) => query?.get(key)?.trim()).find(Boolean) ?? ''
}

/**
 * Whether a page only searches for others. `home`: the home page the tab opened at, if it did: a
 * search on its site counts too, whatever engine it is.
 */
export function isSearchPage(url: string, home?: string): boolean {
  const page = parsed(url)
  if (!page) return false
  if (ENGINES.test(siteOf(page))) return SEARCHES.test(page.pathname)
  const start = home === undefined ? null : parsed(home)
  return start !== null && siteOf(start) === siteOf(page) && searchedFor(url, QUERY_KEYS) !== ''
}
