export const channels = {
  menu: 'passwords:menu',
  status: 'passwords:status',
  list: 'passwords:list',
  save: 'passwords:save',
  delete: 'passwords:delete',
  reveal: 'passwords:reveal',
  copy: 'passwords:copy',
  generate: 'passwords:generate',
  // /passwords: the UI asks main to open the Passwords page (main relays it, as for skills).
  requestOpen: 'passwords:request-open',
  answerOffer: 'passwords:answer-offer',
  // main → UI
  open: 'passwords:open',
  listChanged: 'passwords:list-changed',
  offerChanged: 'passwords:offer-changed',
} as const

export const MAX_FIELD = 1000
export const MAX_URL = 2048

/** A saved login as the chrome UI sees it: never with its password. */
export interface Login {
  id: string
  /** The site's host. */
  name: string
  username: string
  /** The site's origin. */
  url: string
}

/** Whether logins can be kept on this computer; `reason` says why not. */
export interface PasswordsStatus {
  available: boolean
  reason: string
}

/** A login to add, or with `id` to change; an empty password keeps the stored one. */
export interface LoginInput {
  id?: string
  url: string
  username: string
  password: string
}

/** A login that worked in a page and could be saved. Its password stays in the main process. */
export interface SaveOffer {
  id: number
  host: string
  username: string
  /** Whether it replaces the password of a login already saved. */
  update: boolean
}

/** Save the offered login, leave it, or never ask for its site. */
export type OfferAnswer = 'save' | 'dismiss' | 'never'

/** Expected failures come back as text to show; it never contains a password. */
export type Result = { ok: true } | { ok: false; error: string }
export type Secret = { ok: true; password: string } | { ok: false; error: string }

/** Opens the Passwords page; `url` starts a new login for that site. */
export interface OpenRequest {
  url?: string
}

export interface PasswordsApi {
  /** Shows the native menu with the logins for the current page. */
  menu(): Promise<void>
  status(): Promise<PasswordsStatus>
  /** The saved logins, sorted by site. */
  list(): Promise<Login[]>
  save(login: LoginInput): Promise<Result>
  delete(id: string): Promise<Result>
  reveal(id: string): Promise<Secret>
  /** Copies the password; main clears the clipboard after 30 s. */
  copy(id: string): Promise<Result>
  generate(): Promise<string>
  requestOpen(): Promise<void>
  onOpen(listener: (request: OpenRequest) => void): () => void
  onListChanged(listener: () => void): () => void
  answerOffer(id: number, answer: OfferAnswer): Promise<Result>
  /** Null once the offer is answered or out of date. */
  onOfferChanged(listener: (offer: SaveOffer | null) => void): () => void
}
