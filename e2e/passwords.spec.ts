import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

/** A site whose password is "right-pw", with a sign-in of one page, of two, and by script. */
const pages: Record<string, string> = {
  '/': `<form method="post" action="/in"><input id="u" name="u" autocomplete="username">
      <input id="p" name="p" type="password"><button>Sign in</button></form>
    <iframe srcdoc="<input id=f type=password>"></iframe>`,
  '/two': `<form method="post" action="/two-password">
      <input id="u" name="u" autocomplete="username"><button>Next</button></form>`,
  '/two-password': `<form method="post" action="/in">
      <input id="p" name="p" type="password"><button>Sign in</button></form>`,
  // Like a page drawn by a framework: fields appear later and no form is submitted.
  '/script': `<main></main><script>
      const main = document.querySelector('main')
      setTimeout(() => {
        main.innerHTML = '<input id="u" type="email"><input id="p" type="password">' +
          '<button type="button">Go</button>'
        main.querySelector('button').onclick = () => {
          const right = main.querySelector('#p').value === 'right-pw'
          main.hidden = true
          setTimeout(() => {
            if (right) main.textContent = 'Welcome'
            main.hidden = false
          }, 200)
        }
      }, 300)
    </script>`,
  '/other': 'Another page',
}

test.beforeAll(async () => {
  server = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      const path = request.url ?? '/'
      const right = new URLSearchParams(body).get('p') === 'right-pw'
      response.writeHead(200, { 'content-type': 'text/html' })
      const html =
        path === '/in' ? (right ? 'Welcome' : `Wrong password ${pages['/']}`) : pages[path]
      response.end(`<!doctype html><title>Sign in</title>${html ?? ''}`)
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  origin = `http://localhost:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => new Promise<void>((done) => server.close(() => done())))

function launch(userData: string) {
  return electron.launch({
    args: [...args, `--user-data-dir=${userData}`],
    env: { ...process.env, CLAUDE_CLI_PATH: join(tmpdir(), 'no-such-claude-cli') },
  })
}

/** Test machines have no keyring; this stands in for the operating system's encryption. */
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
async function openPage(
  app: ElectronApplication,
  path = '/',
): Promise<{ window: Page; page: Page }> {
  const window = await chromeWindow(app)
  const prompt = window.getByRole('textbox', { name: 'Prompt' })
  await prompt.fill(`${origin}${path}`)
  await prompt.press('Enter')
  return { window, page: await windowAt(app, (url) => url === `${origin}${path}`) }
}
const saveBar = (window: Page) => window.getByRole('region', { name: 'Save login' })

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

test('saves a login once it worked, and fills it without a click after a restart', async () => {
  const userData = newProfile()
  let app = await launch(userData)
  try {
    await encrypt(app)
    const opened = await openPage(app)
    const { window } = opened
    let { page } = opened
    const signIn = async (password: string) => {
      await page.locator('#u').fill('ann')
      await page.locator('#p').fill(password)
      await page.locator('#p').press('Enter')
    }
    await signIn('wrong-pw')
    await expect(page.locator('body')).toContainText('Wrong password')
    // Longer than it takes to tell that a sign-in worked.
    await page.waitForTimeout(2500)
    await expect(saveBar(window)).toBeHidden()
    await signIn('right-pw')
    await expect(page.locator('body')).toContainText('Welcome')
    await expect(saveBar(window)).toContainText('(ann)')
    await saveBar(window).getByRole('button', { name: 'Save' }).click()
    await expect(saveBar(window)).toBeHidden()
    // Known now: no offer again. The page is filled in the same run too.
    ;({ page } = await openPage(app))
    await expect(page.locator('#p')).toHaveValue('right-pw')
    await page.locator('#p').press('Enter')
    await expect(page.locator('body')).toContainText('Welcome')
    await page.waitForTimeout(2000)
    await expect(saveBar(window)).toBeHidden()
    await openPage(app, '/other')
  } finally {
    await app.close()
  }
  const stored = readFileSync(join(userData, 'passwords.json'), 'utf8')
  expect(stored).toContain('ann')
  expect(stored).not.toContain('right-pw')

  app = await launch(userData)
  try {
    await encrypt(app)
    let { page } = await openPage(app)
    await expect(page.locator('#u')).toHaveValue('ann')
    await expect(page.locator('#p')).toHaveValue('right-pw')
    await expect(page.frameLocator('iframe').locator('#f')).toHaveValue('')
    // The page can't see the marker its password field got in the isolated world.
    expect(await page.evaluate(() => 'antimonyFilled' in globalThis)).toBe(false)

    ;({ page } = await openPage(app, '/two'))
    await expect(page.locator('#u')).toHaveValue('ann')
    await page.locator('#u').press('Enter')
    await expect(page.locator('#p')).toHaveValue('right-pw')

    ;({ page } = await openPage(app, '/script'))
    await expect(page.locator('#u')).toHaveValue('ann')
    await expect(page.locator('#p')).toHaveValue('right-pw')

    // File → Fill Login… still fills, here a field the user emptied.
    await page.locator('#p').fill('')
    const menu = await interceptMenus(app)
    await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()!.getMenuItemById('fill-login')!.click(),
    )
    await expect.poll(menu.labels).toContain('ann')
    await menu.click('ann')
    await expect(page.locator('#p')).toHaveValue('right-pw')
  } finally {
    await app.close()
  }
})

test('offers a login of a two-page sign-in and of one sent by script', async () => {
  const app = await launch(newProfile())
  try {
    await encrypt(app)
    const opened = await openPage(app, '/two')
    const { window } = opened
    let { page } = opened
    await page.locator('#u').fill('bob')
    await page.locator('#u').press('Enter')
    await page.locator('#p').fill('right-pw')
    await page.locator('#p').press('Enter')
    await expect(saveBar(window)).toContainText('(bob)')
    await saveBar(window).getByRole('button', { name: 'Not now' }).click()
    await expect(saveBar(window)).toBeHidden()

    ;({ page } = await openPage(app, '/script'))
    await page.locator('#u').fill('cat@example.com')
    await page.locator('#p').fill('wrong-pw')
    await page.getByRole('button', { name: 'Go' }).click()
    await page.waitForTimeout(2000)
    await expect(saveBar(window)).toBeHidden()
    await page.locator('#p').fill('right-pw')
    await page.getByRole('button', { name: 'Go' }).click()
    await expect(page.locator('main')).toHaveText('Welcome')
    await expect(saveBar(window)).toContainText('(cat@example.com)')
  } finally {
    await app.close()
  }
})

test('the Passwords page saves only where the system can encrypt', async () => {
  const app = await launch(newProfile())
  try {
    const { window } = await openPage(app)
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    const open = async () => {
      await prompt.fill('/passwords')
      await prompt.press('Escape')
      await prompt.press('Enter')
    }
    await open()
    const view = window.getByRole('region', { name: 'Passwords' })
    await expect(view).toContainText('Logins can’t be saved on this computer')
    await view.getByRole('button', { name: 'Close passwords' }).click()
    await encrypt(app)
    await open()
    await view.getByRole('button', { name: 'Add login' }).click()
    await view.getByLabel('Website').fill(origin)
    await view.getByLabel('Username').fill('ann')
    await view.getByLabel('Password', { exact: true }).fill('local-secret')
    await view.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(view.getByRole('button', { name: /^Edit localhost.* ann$/ })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('sites can create and use a passkey', async () => {
  const app = await launch(newProfile())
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
