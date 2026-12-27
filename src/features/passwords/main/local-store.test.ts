import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { createLocalStore, type Encryption } from './local-store'

const encryption = (backend = 'gnome_libsecret', available = true): Encryption => ({
  isEncryptionAvailable: () => available,
  getSelectedStorageBackend: () => backend,
  encryptString: (text) => Buffer.from([...Buffer.from(text)].map((byte) => byte ^ 0x5a)),
  decryptString: (data) => Buffer.from([...data].map((byte) => byte ^ 0x5a)).toString(),
})
const newFile = () => join(mkdtempSync(join(tmpdir(), 'antimony-passwords-')), 'passwords.json')
const login = { url: 'https://example.com', username: 'ann', password: 'hunter2-secret' }

it('keeps logins across restarts and never writes a password in plain text', () => {
  const file = newFile()
  createLocalStore(file, encryption(), 'linux').save(login)
  const written = readFileSync(file, 'utf8')
  expect(written).toContain('ann')
  expect(written).not.toContain('hunter2-secret')
  const store = createLocalStore(file, encryption(), 'linux')
  const [saved] = store.list()
  expect(saved).toEqual({
    source: 'local',
    id: saved!.id,
    name: 'example.com',
    username: 'ann',
    url: 'https://example.com',
  })
  expect(store.password(saved!.id)).toBe('hunter2-secret')
})

it('changes a login, keeping the password when none is given, and deletes it', () => {
  const store = createLocalStore(newFile(), encryption(), 'linux')
  store.save(login)
  const { id } = store.list()[0]!
  store.save({ id, url: login.url, username: 'bob', password: '' })
  expect(store.list()).toMatchObject([{ id, username: 'bob' }])
  expect(store.password(id)).toBe('hunter2-secret')
  store.save({ id, url: login.url, username: 'bob', password: 'other' })
  expect(store.password(id)).toBe('other')
  store.delete(id)
  expect(store.list()).toEqual([])
  expect(() => store.password(id)).toThrow('no longer exists')
})

it('saves nothing without real encryption', () => {
  const plain = createLocalStore(newFile(), encryption('basic_text'), 'linux')
  expect(plain.unavailable()).toContain('no keyring')
  expect(() => plain.save(login)).toThrow('no keyring')
  const none = createLocalStore(newFile(), encryption('', false), 'win32')
  expect(() => none.save(login)).toThrow('no way to encrypt')
  expect(plain.list()).toEqual([])
})
