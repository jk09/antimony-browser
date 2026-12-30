import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { newProfile } from './profile'

// Chromium refuses to run as root with its sandbox on (e.g. in containers); CI runs as a normal user.
const args = ['.', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])]

// A page as strict as they get: it allows no scripts, styles or requests of anyone else.
const pages: Record<string, string> = {
  '/article': `<!doctype html><title>Lions</title><h1>Lions</h1>
    <p id="text">Lions <a id="link" href="/next">sleep a lot</a>. Run <code>roar()</code> now.</p>
    <p id="late">Later</p>`,
  '/next': '<!doctype html><title>Next</title><p id="text">Another page</p>',
}

let server: Server
let origin: string

test.beforeAll(async () => {
  server = createServer((request, response) => {
    const body = pages[request.url ?? '/']
    response.writeHead(body ? 200 : 404, {
      'content-type': 'text/html',
      'content-security-policy': "default-src 'none'; require-trusted-types-for 'script'",
    })
    response.end(body ?? 'not found')
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

test.afterAll(() => new Promise<void>((done) => server.close(() => done())))

const launch = () =>
  electron.launch({
    args: [...args, `--user-data-dir=${newProfile()}`],
    env: {
      ...process.env,
      CLAUDE_CLI_PATH: resolve(import.meta.dirname, 'fixtures/fake-claude.mjs'),
    },
  })

async function prompt(app: ElectronApplication) {
  const window = await app.firstWindow()
  const location = window.getByRole('textbox', { name: 'Prompt' })
  await expect(async () => {
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.getMenuItemById('prompt')!.click())
    await expect(location).toBeFocused({ timeout: 1000 })
  }).toPass()
  return { window, location }
}

test('/translate translates the page in place, and brings the original back', async () => {
  const app = await launch()
  try {
    const { window, location } = await prompt(app)
    const enter = async (text: string) => {
      await location.fill(text)
      await location.press('Enter')
    }
    const url = `${origin}/article`
    await enter(url)
    await expect.poll(() => app.windows().find((page) => page.url() === url)).toBeTruthy()
    const page = app.windows().find((candidate) => candidate.url() === url)!
    await page.waitForLoadState('load')
    const before = await page.evaluate(() => document.body.innerHTML)
    const conversation = window.getByRole('region', { name: 'Conversation' })

    await enter('/translate Slovak')
    await expect(conversation).toContainText('This needs page access')
    await enter('/page-access on')
    await enter('/translate Slovak')
    await expect(conversation).toContainText('Translated into Slovak.', { timeout: 20_000 })
    await expect(page.locator('h1')).toHaveText('LIONS')
    await expect(page.locator('#text')).toHaveText('LIONS SLEEP A LOT. RUN roar() NOW.')
    await expect(page.locator('#link')).toHaveAttribute('href', '/next')

    // The simplified page shows the translation too.
    await enter('/viewer')
    await expect
      .poll(() =>
        app.evaluate(
          ({ webContents }, address) =>
            webContents
              .getAllWebContents()
              .find((contents) => contents.getURL() === address)!
              .executeJavaScriptInIsolatedWorld(1005, [
                { code: 'globalThis.antimonyViewer?.shadow.textContent ?? ""' },
              ]) as Promise<string>,
          url,
        ),
      )
      .toContain('LIONS SLEEP A LOT')
    await enter('/viewer')

    await enter('/translate original')
    await expect(conversation).toContainText('The page shows its original text again.')
    expect(await page.evaluate(() => document.body.innerHTML)).toBe(before)

    await page.locator('#link').click()
    await expect.poll(() => app.windows().some((p) => p.url() === `${origin}/next`)).toBe(true)
  } finally {
    await app.close()
  }
})
