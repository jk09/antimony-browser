import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test'
import { newProfile } from './profile'

const args = ['.', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])]

let server: Server
let origin: string

test.beforeAll(async () => {
  server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html' })
    response.end(`<!doctype html><title>Sign in</title>
      <form method="post" action="/"><input id="u" name="u" autocomplete="username">
        <input id="p" name="p" type="password"><button>Sign in</button></form>
      <iframe srcdoc="<input id=f type=password>"></iframe>`)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  origin = `http://localhost:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => new Promise<void>((done) => server.close(() => done())))

function launch(userData: string, env: Record<string, string>) {
  return electron.launch({
    args: [...args, `--user-data-dir=${userData}`],
    env: { ...process.env, CLAUDE_CLI_PATH: join(tmpdir(), 'no-such-claude-cli'), ...env },
  })
}

async function windowAt(app: ElectronApplication, matches: (url: string) => boolean) {
  const find = () => app.windows().find((candidate) => matches(candidate.url()))
  await expect.poll(find).toBeTruthy()
  const found = find()!
  await found.waitForLoadState('load')
  return found
}

/** The chrome UI. After a restart the restored page can appear first, so not `firstWindow()`. */
const chromeWindow = (app: ElectronApplication) =>
  windowAt(app, (url) => url.startsWith('file:') && url.endsWith('/renderer/index.html'))
const testPage = (app: ElectronApplication) => windowAt(app, (url) => url === `${origin}/`)

async function openPage(app: ElectronApplication): Promise<{ window: Page; page: Page }> {
  const window = await chromeWindow(app)
  const prompt = window.getByRole('textbox', { name: 'Prompt' })
  await prompt.fill(`${origin}/`)
  await prompt.press('Enter')
  return { window, page: await testPage(app) }
}

/** Native menus can't be clicked from here: keeps the last one shown and clicks its items. */
async function interceptMenus(app: ElectronApplication) {
  await app.evaluate(({ Menu }) => {
    Menu.prototype.popup = function (this: Electron.Menu) {
      Object.assign(globalThis, { shownMenu: this })
    }
  })
  type Shown = { shownMenu?: Electron.Menu }
  return {
    labels: () =>
      app.evaluate(() => (globalThis as Shown).shownMenu?.items.map((item) => item.label) ?? []),
    click: (label: string) =>
      app.evaluate((_electron, wanted) => {
        ;(globalThis as Shown).shownMenu!.items.find((item) => item.label === wanted)!.click()
      }, label),
  }
}

test('unlocks Bitwarden and fills only the login that matches the page', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'antimony-bw-'))
  const vault = join(dir, 'vault.json')
  const login = (id: string, uri: string) => ({
    id,
    type: 1,
    name: id,
    login: { username: `user-${id}`, password: `secret-${id}`, uris: [{ match: null, uri }] },
  })
  writeFileSync(
    vault,
    JSON.stringify([login('mine', origin), login('other', 'https://example.com')]),
  )
  const bw = resolve(import.meta.dirname, 'fixtures/fake-bw.mjs')
  chmodSync(bw, 0o755)
  const userData = newProfile()
  const app = await launch(userData, {
    BW_PATH: bw,
    FAKE_BW_VAULT: vault,
    FAKE_BW_LOG: join(dir, 'log'),
  })
  try {
    const { window, page } = await openPage(app)
    const menu = await interceptMenus(app)
    const key = window.getByRole('button', { name: 'Passwords for this page' })
    await key.click()
    await expect.poll(menu.labels).toContain('Unlock Bitwarden…')
    await menu.click('Unlock Bitwarden…')

    const view = window.getByRole('region', { name: 'Passwords' })
    await view.getByLabel(/master password/).fill('wrong')
    await view.getByRole('button', { name: 'Unlock' }).click()
    await expect(view.getByRole('alert')).toContainText('did not accept')
    await view.getByLabel(/master password/).fill('master')
    await view.getByRole('button', { name: 'Unlock' }).click()
    await expect(view.getByText('user-other')).toBeVisible()
    await expect(view).not.toContainText('secret-')
    await view.getByRole('button', { name: 'Close passwords' }).click()

    await key.click()
    await expect.poll(menu.labels).toContain('user-mine — Bitwarden')
    expect((await menu.labels()).join()).not.toContain('user-other')
    await menu.click('user-mine — Bitwarden')
    await expect(page.locator('#p')).toHaveValue('secret-mine')
    await expect(page.locator('#u')).toHaveValue('user-mine')
    await expect(page.frameLocator('iframe').locator('#f')).toHaveValue('')

    // The page can't see the marker its password field got in the isolated world.
    expect(await page.evaluate(() => 'antimonyFilled' in globalThis)).toBe(false)
    expect(readFileSync(join(dir, 'log'), 'utf8')).not.toMatch(/secret-|"master"|session-key/)
  } finally {
    await app.close()
  }
})

test('keeps logins on this computer only encrypted, and fills them after a restart', async () => {
  const userData = newProfile()
  const env = { BW_PATH: join(tmpdir(), 'no-such-bw') }
  // Test machines have no keyring; this stands in for the operating system's encryption.
  const encrypt = (app: ElectronApplication) =>
    app.evaluate(({ safeStorage }) => {
      const flip = (data: Buffer) => Buffer.from([...data].map((byte) => byte ^ 0x5a))
      Object.assign(safeStorage, {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => 'gnome_libsecret',
        encryptString: (text: string) => flip(Buffer.from(text)),
        decryptString: (data: Buffer) => flip(data).toString(),
      })
    })
  let app = await launch(userData, env)
  try {
    const { window } = await openPage(app)
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    await prompt.fill('/passwords')
    await prompt.press('Escape')
    await prompt.press('Enter')
    const view = window.getByRole('region', { name: 'Passwords' })
    await expect(view).toContainText('Logins can’t be saved on this computer')
    await view.getByRole('button', { name: 'Close passwords' }).click()

    await encrypt(app)
    await prompt.fill('/passwords')
    await prompt.press('Escape')
    await prompt.press('Enter')
    await view.getByRole('button', { name: 'Add login' }).click()
    await view.getByLabel('Website').fill(origin)
    await view.getByLabel('Username').fill('ann')
    await view.getByLabel('Password', { exact: true }).fill('local-secret')
    await view.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(view.getByRole('button', { name: /^Edit localhost.* ann$/ })).toBeVisible()
  } finally {
    await app.close()
  }
  expect(readFileSync(join(userData, 'passwords.json'), 'utf8')).not.toContain('local-secret')

  app = await launch(userData, env)
  try {
    const window = await chromeWindow(app)
    await encrypt(app)
    // The page from before the restart is restored.
    const page = await testPage(app)
    const menu = await interceptMenus(app)
    await window.getByRole('button', { name: 'Passwords for this page' }).click()
    await expect.poll(menu.labels).toContain('ann — this computer')
    await menu.click('ann — this computer')
    await expect(page.locator('#p')).toHaveValue('local-secret')
  } finally {
    await app.close()
  }
})

test('sites can create and use a passkey', async () => {
  const app = await launch(newProfile(), {})
  try {
    const { page } = await openPage(app)
    // A virtual authenticator in place of Windows Hello.
    await app.evaluate(async ({ webContents }, url) => {
      const { debugger: devtools } = webContents
        .getAllWebContents()
        .find((contents) => contents.getURL() === url)!
      devtools.attach()
      await devtools.sendCommand('WebAuthn.enable')
      await devtools.sendCommand('WebAuthn.addVirtualAuthenticator', {
        options: {
          protocol: 'ctap2',
          transport: 'internal',
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      })
    }, `${origin}/`)
    const same = await page.evaluate(async () => {
      const challenge = new Uint8Array(16)
      const created = (await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { name: 'Test' },
          user: { id: new Uint8Array(4), name: 'ann', displayName: 'Ann' },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        },
      })) as PublicKeyCredential
      const used = (await navigator.credentials.get({
        publicKey: { challenge, allowCredentials: [{ type: 'public-key', id: created.rawId }] },
      })) as PublicKeyCredential
      return used.id === created.id
    })
    expect(same).toBe(true)
  } finally {
    await app.close()
  }
})

test('offers to save a submitted login, every time', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'antimony-bw-'))
  const vault = join(dir, 'vault.json')
  writeFileSync(vault, '[]')
  const app = await launch(newProfile(), {
    BW_PATH: resolve(import.meta.dirname, 'fixtures/fake-bw.mjs'),
    FAKE_BW_VAULT: vault,
  })
  try {
    const { window, page } = await openPage(app)
    const menu = await interceptMenus(app)
    await window.getByRole('button', { name: 'Passwords for this page' }).click()
    await expect.poll(menu.labels).toContain('Unlock Bitwarden…')
    await menu.click('Unlock Bitwarden…')
    const view = window.getByRole('region', { name: 'Passwords' })
    await view.getByLabel(/master password/).fill('master')
    await view.getByRole('button', { name: 'Unlock' }).click()
    await expect(view).toContainText('Bitwarden is unlocked')
    await view.getByRole('button', { name: 'Close passwords' }).click()

    const bar = window.getByRole('region', { name: 'Save login' })
    for (let round = 0; round < 8; round++) {
      await page.locator('#u').fill(`user-${round}`)
      await page.locator('#p').fill('typed-secret')
      await page.locator('#p').press('Enter')
      await expect(bar).toContainText(`user-${round}`)
      // The form's own navigation must be over before the next round types.
      await expect(page.locator('#p')).toHaveValue('')
      if (round < 7) await bar.getByRole('button', { name: 'Not now' }).click()
      if (round < 7) await expect(bar).toBeHidden()
    }
    expect(readFileSync(vault, 'utf8')).toBe('[]')
    await bar.getByRole('button', { name: 'Save in Bitwarden' }).click()
    await expect(bar).toBeHidden()
    expect(readFileSync(vault, 'utf8')).toContain('typed-secret')
  } finally {
    await app.close()
  }
})
