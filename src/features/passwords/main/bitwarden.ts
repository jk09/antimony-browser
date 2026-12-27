import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import type { BitwardenState, Login } from '../ipc'
import { hostOf, type LoginUri } from '../shared/match'

export const BW_TIMEOUT_MS = 30_000
export const AUTO_LOCK_MS = 15 * 60_000
/** The variable `bw unlock` reads the master password from; set for that one process only. */
const PASSWORD_VARIABLE = 'ANTIMONY_BW_PASSWORD'
const LOGIN_ITEM = 1

export type SpawnFn = (command: string, args: string[], options: SpawnOptions) => ChildProcess

/** A program and the arguments that come before Antimony's own. */
export interface Command {
  file: string
  args: string[]
}

/**
 * The Bitwarden CLI: BW_PATH, else the first `bw` on PATH or in the usual install folders. npm
 * installs a `bw.cmd` on Windows, which can't be started without a shell: its script is run with
 * Node.js instead. Null if there is none.
 */
export function bwCommand(
  env: NodeJS.ProcessEnv,
  {
    platform = process.platform,
    exists = (path: string) => existsSync(path),
  }: { platform?: NodeJS.Platform; exists?: (path: string) => boolean } = {},
): Command | null {
  const configured = env['BW_PATH']?.trim()
  if (configured) return { file: configured, args: [] }
  const windows = platform === 'win32'
  const dirs = [
    ...(env['PATH'] ?? env['Path'] ?? '').split(windows ? ';' : delimiter),
    ...(windows
      ? [
          join(env['LOCALAPPDATA'] ?? '', 'Microsoft', 'WinGet', 'Links'),
          join(env['ProgramData'] ?? 'C:\\ProgramData', 'chocolatey', 'bin'),
          join(env['APPDATA'] ?? '', 'npm'),
        ]
      : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/snap/bin']),
  ].filter(Boolean)
  for (const dir of dirs) {
    const file = join(dir, windows ? 'bw.exe' : 'bw')
    if (exists(file)) return { file, args: [] }
    const script = join(dir, 'node_modules', '@bitwarden', 'cli', 'build', 'bw.js')
    if (windows && exists(join(dir, 'bw.cmd')) && exists(script)) {
      const node = dirs.map((other) => join(other, 'node.exe')).find((path) => exists(path))
      return { file: node ?? 'node.exe', args: [script] }
    }
  }
  return null
}

/** What Antimony keeps of an unlocked vault item: no password. */
export interface VaultLogin extends Login {
  uris: LoginUri[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown) => (typeof value === 'string' ? value : '')

/** The logins in `bw list items` output; other item types and trashed items are left out. */
export function parseItems(json: string): VaultLogin[] {
  const items: unknown = JSON.parse(json)
  if (!Array.isArray(items)) throw new TypeError('expected a list')
  const logins: VaultLogin[] = []
  for (const item of items) {
    if (!isRecord(item) || item['type'] !== LOGIN_ITEM || item['deletedDate']) continue
    if (typeof item['id'] !== 'string' || !isRecord(item['login'])) continue
    const uris = (Array.isArray(item['login']['uris']) ? item['login']['uris'] : [])
      .filter(isRecord)
      .filter((uri) => typeof uri['uri'] === 'string')
      .map((uri) => ({
        uri: uri['uri'] as string,
        match: typeof uri['match'] === 'number' ? uri['match'] : null,
      }))
    logins.push({
      source: 'bitwarden',
      id: item['id'],
      name: text(item['name']),
      username: text(item['login']['username']),
      url: uris[0]?.uri ?? '',
      uris,
    })
  }
  return logins
}

export interface Bitwarden {
  unlocked(): boolean
  status(): Promise<{ state: BitwardenState; email: string }>
  /** The logins read when the vault was unlocked; empty while locked. */
  list(): VaultLogin[]
  unlock(masterPassword: string): Promise<void>
  /** Forgets the session and the logins, and locks the vault. */
  lock(): Promise<void>
  /** Like `lock`, without waiting: for quitting. */
  abandon(): void
  password(id: string): Promise<string>
  save(login: { id?: string; url: string; username: string; password: string }): Promise<void>
}

/**
 * The user's Bitwarden vault through their own `bw` login. Commands run one at a time without a
 * shell; secrets go through the environment or stdin, never arguments. Errors are fixed texts:
 * what `bw` prints is never passed on.
 */
export function createBitwarden({
  command,
  spawn = nodeSpawn,
  onChanged = () => {},
  timeoutMs = BW_TIMEOUT_MS,
}: {
  command: () => Command | null
  spawn?: SpawnFn
  /** The list of logins changed, or the vault was locked. */
  onChanged?: () => void
  timeoutMs?: number
}): Bitwarden {
  let session: string | null = null
  let logins: VaultLogin[] = []
  let lockTimer: ReturnType<typeof setTimeout> | undefined
  let queue: Promise<unknown> = Promise.resolve()

  const environment = (extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
    const env: NodeJS.ProcessEnv = { ...process.env, BW_NOINTERACTION: 'true', NO_COLOR: '1' }
    delete env['BW_SESSION']
    return { ...env, ...extra }
  }

  const start = (
    args: string[],
    { stdin, env = {} }: { stdin?: string; env?: NodeJS.ProcessEnv },
  ) =>
    new Promise<string>((resolve, reject) => {
      const bw = command()
      if (!bw) {
        reject(new Error('The Bitwarden command-line tool isn’t installed.'))
        return
      }
      const child = spawn(bw.file, [...bw.args, ...args], {
        env: environment(env),
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
      })
      const chunks: Buffer[] = []
      const timer = setTimeout(() => {
        child.kill()
        reject(new Error('Bitwarden took too long to answer.'))
      }, timeoutMs)
      child.stdout?.on('data', (chunk: Buffer) => chunks.push(chunk))
      child.on('error', () => {
        clearTimeout(timer)
        reject(new Error('The Bitwarden command-line tool could not be started.'))
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        if (code === 0) resolve(Buffer.concat(chunks).toString('utf8').trim())
        else reject(new Error('Bitwarden refused the request.'))
      })
      child.stdin?.on('error', () => {})
      child.stdin?.end(stdin ?? '')
    })

  /** `bw` rewrites its data file, so commands wait for each other. */
  const run = (args: string[], options: Parameters<typeof start>[1] = {}) => {
    const result = queue.then(() => start(args, options))
    queue = result.catch(() => {})
    return result
  }

  const forget = () => {
    clearTimeout(lockTimer)
    session = null
    logins = []
  }
  const lock = async () => {
    if (session === null) return
    forget()
    onChanged()
    await run(['lock']).catch(() => {})
  }
  const touch = () => {
    clearTimeout(lockTimer)
    lockTimer = setTimeout(() => void lock(), AUTO_LOCK_MS)
    lockTimer.unref?.()
  }
  /** Runs a command on the unlocked vault. */
  const vault = async (args: string[], stdin?: string) => {
    if (session === null) throw new Error('Unlock Bitwarden first.')
    touch()
    return run(args, { ...(stdin !== undefined && { stdin }), env: { BW_SESSION: session } })
  }
  const refresh = async () => {
    const items = parseItems(await vault(['list', 'items']))
    // Locked while it was read.
    if (session === null) return
    logins = items
    onChanged()
  }
  const item = async (id: string): Promise<Record<string, unknown>> => {
    if (session === null) throw new Error('Unlock Bitwarden first.')
    if (!logins.some((login) => login.id === id)) throw new Error('This login no longer exists.')
    const parsed: unknown = JSON.parse(await vault(['get', 'item', id]))
    if (!isRecord(parsed) || !isRecord(parsed['login'])) {
      throw new Error('Bitwarden sent an unexpected answer.')
    }
    return parsed
  }
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64')

  return {
    unlocked: () => session !== null,
    async status() {
      if (!command()) return { state: 'missing', email: '' }
      let raw: unknown
      try {
        raw = JSON.parse(await run(['status']))
      } catch {
        return { state: 'missing', email: '' }
      }
      const status = isRecord(raw) ? raw : {}
      const email = text(status['userEmail'])
      if (session !== null) return { state: 'unlocked', email }
      return { state: status['status'] === 'unauthenticated' ? 'logged-out' : 'locked', email }
    },
    list: () => logins,
    async unlock(masterPassword) {
      let key: string
      try {
        key = await run(['unlock', '--raw', '--passwordenv', PASSWORD_VARIABLE], {
          env: { [PASSWORD_VARIABLE]: masterPassword },
        })
      } catch (error) {
        const refused = error instanceof Error && error.message.includes('refused')
        throw refused ? new Error('Bitwarden did not accept this master password.') : error
      }
      if (!key) throw new Error('Bitwarden did not unlock the vault.')
      session = key
      touch()
      try {
        // Pulls changes made elsewhere; offline, the copy on this computer is used.
        await vault(['sync']).catch(() => {})
        await refresh()
      } catch {
        await lock()
        throw new Error('Bitwarden unlocked, but its logins could not be read.')
      }
    },
    lock,
    abandon() {
      if (session === null) return
      forget()
      const bw = command()
      if (!bw) return
      const child = spawn(bw.file, [...bw.args, 'lock'], {
        env: environment({}),
        stdio: 'ignore',
        detached: true,
        windowsHide: true,
      })
      child.on('error', () => {})
      child.unref()
    },
    async password(id) {
      const found = await item(id)
      if (found['reprompt'] === 1) {
        // The user set this item to ask for the master password on every use.
        throw new Error('This item asks for your master password each time. Use Bitwarden’s app.')
      }
      return text((found['login'] as Record<string, unknown>)['password'])
    },
    async save({ id, url, username, password }) {
      if (id === undefined) {
        if (!password) throw new Error('Enter a password.')
        const created = {
          type: LOGIN_ITEM,
          name: hostOf(url),
          notes: null,
          favorite: false,
          fields: [],
          reprompt: 0,
          organizationId: null,
          collectionIds: null,
          folderId: null,
          login: { username, password, totp: null, uris: [{ match: null, uri: url }] },
        }
        await vault(['create', 'item'], encode(created))
      } else {
        // Everything Antimony doesn't edit (notes, fields, further addresses) is sent back as is.
        const current = await item(id)
        const login = current['login'] as Record<string, unknown>
        const uris = Array.isArray(login['uris']) ? login['uris'] : []
        const first = isRecord(uris[0]) ? uris[0] : { match: null }
        const changed = {
          ...current,
          login: {
            ...login,
            username,
            password: password || login['password'],
            uris: url ? [{ ...first, uri: url }, ...uris.slice(1)] : uris,
          },
        }
        await vault(['edit', 'item', id], encode(changed))
      }
      await refresh()
    },
  }
}
