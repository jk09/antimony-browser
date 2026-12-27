/** Bitwarden's URI match settings (`login.uris[].match`); null is the user's default, by domain. */
export const uriMatch = {
  domain: 0,
  host: 1,
  startsWith: 2,
  exact: 3,
  regularExpression: 4,
  never: 5,
} as const

export interface LoginUri {
  uri: string
  match: number | null
}

function parse(address: string): URL | null {
  const text = address.trim()
  if (!text) return null
  try {
    const url = new URL(
      /^[a-z][a-z\d+.-]*:/i.test(text) && !/^[^/]*:\d/.test(text) ? text : `https://${text}`,
    )
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
  } catch {
    return null
  }
}

const isLoopback = (host: string) =>
  host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '[::1]'

const isIp = (host: string) => /^[\d.]+$/.test(host) || host.startsWith('[')

/** Passwords are only filled where nobody on the network can read them: HTTPS or this computer. */
export function isFillable(address: string): boolean {
  try {
    const url = new URL(address)
    return url.protocol === 'https:' || (url.protocol === 'http:' && isLoopback(url.hostname))
  } catch {
    return false
  }
}

/** The address a login is saved under: the page's origin, or null if it isn't a web address. */
export function siteOf(address: string): string | null {
  return parse(address)?.origin ?? null
}

/** The host shown for a site ("example.com", "localhost:3000"). */
export function hostOf(address: string): string {
  return parse(address)?.host ?? address
}

/**
 * Whether a login saved for `saved` may be offered on `page`: the same host or a subdomain of it.
 * Servers on this computer are told apart by port. Bitwarden's exact, host and never settings
 * apply; its starts-with and regular-expression rules never match here.
 */
export function matches(saved: LoginUri, page: string): boolean {
  const target = parse(page)
  const url = parse(saved.uri)
  if (!target || !url) return false
  switch (saved.match ?? uriMatch.domain) {
    case uriMatch.exact:
      return url.href === target.href
    case uriMatch.host:
      return url.host === target.host
    case uriMatch.domain:
      break
    default:
      return false
  }
  if (isLoopback(url.hostname) || isIp(url.hostname)) return url.host === target.host
  if (url.hostname === target.hostname) return true
  // A bare "com" must not match every site.
  return url.hostname.includes('.') && target.hostname.endsWith(`.${url.hostname}`)
}
