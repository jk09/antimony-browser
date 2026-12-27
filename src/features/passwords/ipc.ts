export const channels = {
  menu: 'passwords:menu',
  status: 'passwords:status',
  list: 'passwords:list',
  save: 'passwords:save',
  delete: 'passwords:delete',
  reveal: 'passwords:reveal',
  copy: 'passwords:copy',
  generate: 'passwords:generate',
  unlock: 'passwords:unlock',
  lock: 'passwords:lock',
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

/** Where a login is kept: encrypted on this computer, or in the user's Bitwarden vault. */
export type LoginSource = 'local' | 'bitwarden'

/** Names one login across both sources. */
export interface LoginRef {
  source: LoginSource
  id: string
}

/** A login as the chrome UI sees it: never with its password. */
export interface Login extends LoginRef {
  /** Bitwarden's item name, or the site's host. */
  name: string
  username: string
  /** The first address it is for; '' if it has none. */
  url: string
}

export type BitwardenState = 'missing' | 'logged-out' | 'locked' | 'unlocked'

export interface PasswordsStatus {
  /** Whether logins can be kept on this computer; `reason` says why not. */
  local: { available: boolean; reason: string }
  bitwarden: { state: BitwardenState; email: string }
}

/** A login to add, or with `id` to change; an empty password keeps the stored one. */
export interface LoginInput {
  source: LoginSource
  id?: string
  url: string
  username: string
  password: string
}

/** A login submitted in a page that could be saved. Its password stays in the main process. */
export interface SaveOffer {
  id: number
  host: string
  username: string
  /** Where it can be kept; `update` replaces the password of a login already there. */
  places: { source: LoginSource; update: boolean }[]
}

/** Where to save the offered login, not at all, or never for its site. */
export type OfferAnswer = LoginSource | 'dismiss' | 'never'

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
  /** Asks Bitwarden's CLI for its state unless the vault is unlocked. */
  status(): Promise<PasswordsStatus>
  /** Logins kept here and, while unlocked, in Bitwarden, sorted by site. */
  list(): Promise<Login[]>
  save(login: LoginInput): Promise<Result>
  /** Deletes a login kept on this computer. */
  delete(id: string): Promise<Result>
  reveal(ref: LoginRef): Promise<Secret>
  /** Copies the password; main clears the clipboard after 30 s. */
  copy(ref: LoginRef): Promise<Result>
  generate(): Promise<string>
  unlock(masterPassword: string): Promise<Result>
  lock(): Promise<void>
  requestOpen(): Promise<void>
  onOpen(listener: (request: OpenRequest) => void): () => void
  onListChanged(listener: () => void): () => void
  answerOffer(id: number, answer: OfferAnswer): Promise<Result>
  /** Null once the offer is answered or out of date. */
  onOfferChanged(listener: (offer: SaveOffer | null) => void): () => void
}
