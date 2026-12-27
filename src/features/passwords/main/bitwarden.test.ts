import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AUTO_LOCK_MS, bwCommand, createBitwarden, parseItems } from './bitwarden'

const item = {
  object: 'item',
  id: 'id-1',
  type: 1,
  name: 'Example',
  notes: 'keep me',
  reprompt: 0,
  login: {
    username: 'ann',
    password: 'vault-secret',
    uris: [
      { match: null, uri: 'https://example.com' },
      { match: 5, uri: 'https://other.test' },
    ],
  },
}

let dir: string
const vaultFile = () => join(dir, 'vault.json')
const vault = () => JSON.parse(readFileSync(vaultFile(), 'utf8')) as (typeof item)[]
const log = () => readFileSync(join(dir, 'log'), 'utf8')

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'antimony-bw-'))
  writeFileSync(vaultFile(), JSON.stringify([item, { id: 'note', type: 2, name: 'A note' }]))
  vi.stubEnv('FAKE_BW_VAULT', vaultFile())
  vi.stubEnv('FAKE_BW_LOG', join(dir, 'log'))
  vi.stubEnv('BW_SESSION', 'someone-elses')
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

const fake = resolve(import.meta.dirname, '../../../../e2e/fixtures/fake-bw.mjs')
const create = (onChanged = vi.fn()) =>
  createBitwarden({ command: () => ({ file: process.execPath, args: [fake] }), onChanged })

describe('createBitwarden', () => {
  it('unlocks, lists without passwords, and gets the one asked for', async () => {
    const bitwarden = create()
    await expect(bitwarden.status()).resolves.toEqual({ state: 'locked', email: 'me@example.com' })
    await bitwarden.unlock('master')
    await expect(bitwarden.status()).resolves.toMatchObject({ state: 'unlocked' })
    expect(bitwarden.list()).toMatchObject([{ id: 'id-1', name: 'Example', username: 'ann' }])
    expect(JSON.stringify(bitwarden.list())).not.toContain('vault-secret')
    await expect(bitwarden.password('id-1')).resolves.toBe('vault-secret')
    await expect(bitwarden.password('gone')).rejects.toThrow('no longer exists')
  })

  it('refuses a wrong master password without repeating it', async () => {
    const bitwarden = create()
    const error = await bitwarden.unlock('wrong-secret').catch((reason: Error) => reason)
    expect((error as Error).message).toBe('Bitwarden did not accept this master password.')
    expect(bitwarden.unlocked()).toBe(false)
  })

  it('creates and changes items, keeping what Antimony doesn’t edit', async () => {
    const bitwarden = create()
    await bitwarden.unlock('master')
    await bitwarden.save({ url: 'https://new.test', username: 'bob', password: 'new-secret' })
    expect(vault()[2]).toMatchObject({
      type: 1,
      name: 'new.test',
      login: { username: 'bob', password: 'new-secret' },
    })
    expect(bitwarden.list()).toHaveLength(2)
    await bitwarden.save({
      id: 'id-1',
      url: 'https://example.com',
      username: 'ann2',
      password: '',
    })
    expect(vault()[0]).toEqual({ ...item, login: { ...item.login, username: 'ann2' } })
    await bitwarden.save({ id: 'id-1', url: '', username: 'ann2', password: 'changed-secret' })
    expect(vault()[0]!.login).toEqual({
      ...item.login,
      username: 'ann2',
      password: 'changed-secret',
    })
    // No secret is ever an argument, which other programs could read.
    expect(log()).toContain('"edit"')
    expect(log()).not.toMatch(/secret|master"|session-key/)
  })

  it('leaves items that ask for the master password every time to Bitwarden', async () => {
    writeFileSync(vaultFile(), JSON.stringify([{ ...item, reprompt: 1 }]))
    const bitwarden = create()
    await bitwarden.unlock('master')
    await expect(bitwarden.password('id-1')).rejects.toThrow('asks for your master password')
  })

  it('locks on request and after 15 minutes without use, forgetting the logins', async () => {
    const changed = vi.fn()
    const bitwarden = create(changed)
    await bitwarden.unlock('master')
    await bitwarden.lock()
    expect(bitwarden.list()).toEqual([])
    expect(log()).toContain('["lock"]')
    await expect(bitwarden.password('id-1')).rejects.toThrow('Unlock Bitwarden first')

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await bitwarden.unlock('master')
    changed.mockClear()
    vi.advanceTimersByTime(AUTO_LOCK_MS - 1)
    expect(bitwarden.unlocked()).toBe(true)
    vi.advanceTimersByTime(1)
    expect(bitwarden.unlocked()).toBe(false)
    expect(changed).toHaveBeenCalled()
  })

  it('says when the tool is missing', async () => {
    const bitwarden = createBitwarden({ command: () => null })
    await expect(bitwarden.status()).resolves.toEqual({ state: 'missing', email: '' })
    await expect(bitwarden.unlock('x')).rejects.toThrow('isn’t installed')
  })
})

it('finds bw through BW_PATH, PATH and an npm install on Windows', () => {
  expect(bwCommand({ BW_PATH: '/x/bw' })).toEqual({ file: '/x/bw', args: [] })
  expect(
    bwCommand({ PATH: '/a:/b' }, { platform: 'linux', exists: (path) => path === '/b/bw' }),
  ).toEqual({ file: '/b/bw', args: [] })
  expect(bwCommand({ PATH: '/a' }, { platform: 'linux', exists: () => false })).toBeNull()
  const script = join('/npm', 'node_modules', '@bitwarden', 'cli', 'build', 'bw.js')
  const files = [join('/npm', 'bw.cmd'), script, join('/node', 'node.exe')]
  expect(
    bwCommand(
      { PATH: '/node;/npm' },
      { platform: 'win32', exists: (path) => files.includes(path) },
    ),
  ).toEqual({ file: join('/node', 'node.exe'), args: [script] })
})

it('parseItems leaves out trashed items and other types, and survives missing fields', () => {
  const parsed = parseItems(
    JSON.stringify([
      { ...item, deletedDate: '2026-01-01' },
      { id: 'card', type: 3 },
      { id: 'bare', type: 1, name: 'Bare', login: { uris: null, username: null } },
    ]),
  )
  expect(parsed).toEqual([
    { source: 'bitwarden', id: 'bare', name: 'Bare', username: '', url: '', uris: [] },
  ])
})
