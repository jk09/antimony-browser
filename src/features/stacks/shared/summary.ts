const NAMED_PAGES = 3

/** What a stack without a written summary shows: its first pages by title, and how many more. */
export function titlesSummary(pages: readonly { title: string; url: string }[]): string {
  const titles = [...new Set(pages.map((page) => page.title.trim() || hostOf(page.url)))]
  const named = titles.slice(0, NAMED_PAGES)
  const more = titles.length - named.length
  if (more > 0) return `${named.join(', ')} and ${more} more`
  return named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named.at(-1)}` : named.join('')
}

/** The site of an address without `www.`; the address itself if it has none. */
export function hostOf(url: string): string {
  const host = URL.canParse(url) ? new URL(url).host : ''
  return host.replace(/^www\./, '') || url
}
