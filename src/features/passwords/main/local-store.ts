import { randomUUID } from 'node:crypto'
import { createJsonStore } from '../../../app/main/json-store'
import type { Login } from '../ipc'
import { hostOf } from '../shared/match'

/** The part of Electron's safeStorage used here (Windows: DPAPI, macOS: Keychain). */
export interface Encryption {
  isEncryptionAvailable(): boolean
  /** Linux only. */
  getSelectedStorageBackend?(): string
  encryptString(text: string): Buffer
  decryptString(encrypted: Buffer): string
}

interface StoredLogin {
  id: string
  /** The site's origin. */
  url: string
  username: string
  /** The encrypted password, base64. */
  secret: string
  updatedAt: number
  /** When it was last filled or typed in a sign-in that worked. */
  usedAt?: number
}

/** passwords.json */
interface Stored {
  version: 1
  logins: StoredLogin[]
  /** Origins the user never wants to be asked about. */
  never: string[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function parseStored(raw: unknown): Stored {
  if (!isRecord(raw) || raw['version'] !== 1 || !Array.isArray(raw['logins'])) {
    throw new TypeError('expected { version: 1, logins }')
  }
  const logins = raw['logins'].map((login: unknown): StoredLogin => {
    if (
      !isRecord(login) ||
      !['id', 'url', 'username', 'secret'].every((key) => typeof login[key] === 'string') ||
      typeof login['updatedAt'] !== 'number' ||
      !['undefined', 'number'].includes(typeof login['usedAt'])
    ) {
      throw new TypeError('a login is { id, url, username, secret, updatedAt }')
    }
    return login as unknown as StoredLogin
  })
  const never = raw['never']
  if (!Array.isArray(never) || never.some((site) => typeof site !== 'string')) {
    throw new TypeError('never must be a list of sites')
  }
  return { version: 1, logins, never: never as string[] }
}

export interface LocalStore {
  /** '' if logins can be kept here, else why not. */
  unavailable(): string
  list(): Login[]
  /** The logins saved for exactly this origin, the one used last first. */
  forOrigin(origin: string): Login[]
  /** Remembers that the login was used now. */
  touch(id: string): void
  /** Adds a login, or changes the one with `id`; an empty password keeps the stored one. */
  save(login: { id?: string; url: string; username: string; password: string }): void
  password(id: string): string
  delete(id: string): void
  neverAsk(origin: string): boolean
  setNeverAsk(origin: string): void
  flush(): void
}

/** Logins in a JSON file, each password encrypted by the operating system for this user. */
export function createLocalStore(
  file: string,
  encryption: Encryption,
  platform: NodeJS.Platform = process.platform,
): LocalStore {
  const store = createJsonStore(file, {
    parse: parseStored,
    fallback: (): Stored => ({ version: 1, logins: [], never: [] }),
  })
  const unavailable = () => {
    // On Linux without a keyring, "encryption" uses a fixed key anyone can look up.
    if (platform === 'linux' && encryption.getSelectedStorageBackend?.() === 'basic_text') {
      return 'This computer has no keyring to protect passwords with.'
    }
    return encryption.isEncryptionAvailable()
      ? ''
      : 'This computer offers no way to encrypt passwords.'
  }
  const encrypt = (password: string) => {
    const reason = unavailable()
    if (reason) throw new Error(reason)
    return encryption.encryptString(password).toString('base64')
  }
  const find = (id: string) => {
    const login = store.get().logins.find((candidate) => candidate.id === id)
    if (!login) throw new Error('This login no longer exists.')
    return login
  }
  const put = (logins: StoredLogin[]) => {
    store.set({ ...store.get(), logins })
    // Written at once: a saved password must survive a crash.
    store.flush()
  }

  const toLogin = ({ id, url, username }: StoredLogin): Login => ({
    id,
    name: hostOf(url),
    username,
    url,
  })

  return {
    unavailable,
    list: () => store.get().logins.map(toLogin),
    forOrigin: (origin) =>
      store
        .get()
        .logins.filter((login) => login.url === origin)
        .sort((a, b) => (b.usedAt ?? b.updatedAt) - (a.usedAt ?? a.updatedAt))
        .map(toLogin),
    touch(id) {
      const { logins } = store.get()
      store.set({
        ...store.get(),
        logins: logins.map((login) => (login.id === id ? { ...login, usedAt: Date.now() } : login)),
      })
    },
    save({ id, url, username, password }) {
      const stored = id === undefined ? null : find(id)
      if (!stored && !password) throw new Error('Enter a password.')
      const login: StoredLogin = {
        id: stored?.id ?? randomUUID(),
        url,
        username,
        secret: password || !stored ? encrypt(password) : stored.secret,
        updatedAt: Date.now(),
        ...(stored?.usedAt !== undefined && { usedAt: stored.usedAt }),
      }
      put([...store.get().logins.filter((other) => other.id !== login.id), login])
    },
    password(id) {
      const { secret } = find(id)
      try {
        return encryption.decryptString(Buffer.from(secret, 'base64'))
      } catch {
        // Copied from another computer or user, say.
        throw new Error('This password can’t be decrypted on this computer.')
      }
    },
    delete(id) {
      const { id: found } = find(id)
      put(store.get().logins.filter((login) => login.id !== found))
    },
    neverAsk: (origin) => store.get().never.includes(origin),
    setNeverAsk(origin) {
      store.set({ ...store.get(), never: [...new Set([...store.get().never, origin])] })
      store.flush()
    },
    flush: () => store.flush(),
  }
}
