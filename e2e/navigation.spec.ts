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
import { RIBBON, newProfile } from './profile'

// Chromium refuses to run as root with its sandbox on (e.g. in containers); CI runs as a normal user.
const args = ['.', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])]

let server: Server
let origin: string
/** The user agent of the last request for each path. */
const userAgents = new Map<string, string | undefined>()
/** How often each path was requested. */
const requests = new Map<string, number>()

/** A site that signs in through a pop-up of another page, as "Sign in with Google" does. */
const signInPages: Record<string, string> = {
  '/site': `<!doctype html><title>Site</title><h1>Signed out</h1>
    <button onclick="window.open('/sign-in', 'signin', 'width=500,height=600')">Sign in</button>
    <button onclick="const w = window.open('', 'later'); setTimeout(() => (w.location = '/sign-in'), 100)">Sign in later</button>
    <script>onmessage = (e) => (document.querySelector('h1').textContent = e.data)</script>`,
  '/sign-in': `<!doctype html><title>Sign-in</title>
    <button onclick="opener.postMessage('Signed in', origin); setTimeout(() => window.close(), 100)">Allow</button>`,
}

test.beforeAll(async () => {
  server = createServer((request, response) => {
    userAgents.set(request.url ?? '', request.headers['user-agent'])
    requests.set(request.url ?? '', (requests.get(request.url ?? '') ?? 0) + 1)
    response.writeHead(200, { 'content-type': 'text/html' })
    const signIn = signInPages[request.url ?? '']
    if (signIn) return void response.end(signIn)
    response.end(
      request.url === '/links'
        ? '<!doctype html><title>Links</title><a href="/hello" target="_blank">New window</a>'
        : '<!doctype html><title>Test page</title><h1>Hello from the test server</h1>',
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

/** URLs of every WebContents except the chrome UI's. */
const pageUrls = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow, webContents }) => {
    const chromeUi = BrowserWindow.getAllWindows()[0]!.webContents
    return webContents
      .getAllWebContents()
      .filter((contents) => contents !== chromeUi)
      .map((contents) => contents.getURL())
  })

// No Claude Code CLI: these tests never reach a model.
const env = { ...process.env, CLAUDE_CLI_PATH: join(tmpdir(), 'no-such-claude-cli') }

// A fresh profile per launch, so prompt history and settings don't leak between tests.
const launch = () =>
  electron.launch({
    args: [...args, `--user-data-dir=${newProfile()}`],
    env,
  })

/** Clicks File → Assistant Prompt until the prompt shows (the UI subscribes after it loads). */
async function openLocation(app: ElectronApplication, window: Page) {
  const location = window.getByRole('textbox', { name: 'Prompt' })
  await expect(async () => {
    await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()!.getMenuItemById('prompt-sidebar')!.click(),
    )
    await expect(location).toBeFocused({ timeout: 1000 })
  }).toPass()
  return location
}

test('File → Assistant Prompt (Ctrl+Alt+I) loads a typed URL in the page view', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await expect(window.getByRole('textbox', { name: 'Prompt' })).toBeVisible()

    const location = await openLocation(app, window)
    await location.fill(`${origin}/hello`)
    await location.press('Enter')

    await expect.poll(() => pageUrls(app)).toContain(`${origin}/hello`)
    await expect(location).toHaveValue('')
    await expect(location).toBeVisible()
    // Like an address bar: the page gets the keyboard after Enter.
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) => {
          const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children
          return (view as Electron.WebContentsView).webContents.isFocused()
        }),
      )
      .toBe(true)

    // Ctrl+Alt+B hides the panel (it has no close button); Ctrl+Alt+I brings it back.
    await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()!.getMenuItemById('prompt-toggle')!.click(),
    )
    await expect(location).toBeHidden()
    await openLocation(app, window)
    await expect(location).toBeVisible()
  } finally {
    await app.close()
  }
})

test('the page fills its area from the top, and the assistant panel shows its address', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const location = await openLocation(app, window)
    await location.fill(`${origin}/hello`)
    await location.press('Enter')
    await expect(window.getByTestId('page-info')).toContainText(`${origin}/hello`)

    const bounds = () =>
      app.evaluate(({ BrowserWindow }) => {
        const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children
        return view!.getBounds()
      })
    await expect.poll(async () => (await bounds()).y).toBe(RIBBON)
    await expect(window.getByRole('button', { name: /^Page address/ })).toHaveCount(0)
    const before = await bounds()

    // A long address is cut off; it doesn't take room from the page.
    const long = `${origin}/hello?q=${'long'.repeat(200)}`
    await openLocation(app, window)
    await location.fill(long)
    await location.press('Enter')
    await expect(window.getByTestId('page-info')).toContainText(long)
    await window.evaluate(() => new Promise((done) => setTimeout(done, 200)))
    expect(await bounds()).toEqual(before)
  } finally {
    await app.close()
  }
})

test('text that is not a web address goes to the assistant, which needs the Claude Code CLI', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const location = await openLocation(app, window)
    await location.fill('file:///etc/passwd')
    await location.press('Enter')

    await expect(window.getByRole('region', { name: 'Conversation' })).toContainText(
      'Claude Code CLI not found',
    )
    await expect(location).toBeVisible()
    // No tab is created until a page is loaded.
    expect(await pageUrls(app)).toEqual([])

    await location.press('Escape')
    await expect(location).toBeVisible()
  } finally {
    await app.close()
  }
})

test('links that open a new window open a new tab and stack', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const location = await openLocation(app, window)
    await location.fill(`${origin}/links`)
    await location.press('Enter')
    await expect.poll(() => pageUrls(app)).toEqual([`${origin}/links`])

    // The tab's URL is known to main before Playwright has registered the page view's window.
    const linksPage = () => app.windows().find((candidate) => candidate.url() === `${origin}/links`)
    await expect.poll(linksPage).toBeTruthy()
    const page = linksPage()!
    requests.delete('/hello')
    // Ctrl+click opens a tab in the background, loaded once.
    await page.getByRole('link', { name: 'New window' }).click({ modifiers: ['ControlOrMeta'] })
    await expect.poll(() => pageUrls(app)).toHaveLength(2)
    await expect.poll(() => requests.get('/hello')).toBe(1)

    await page.getByRole('link', { name: 'New window' }).click()

    // The first tab keeps its page; the new one is shown instead. No window is created.
    await expect
      .poll(async () => (await pageUrls(app)).sort())
      .toEqual([`${origin}/hello`, `${origin}/hello`, `${origin}/links`])
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
    await expect(window.getByRole('button', { name: /^test-page/ })).toBeVisible()
    // It is loaded once too, and neither has a hold on the page the link is on.
    expect(requests.get('/hello')).toBe(2)
    const opened = app.windows().filter((candidate) => candidate.url() === `${origin}/hello`)
    expect(opened).toHaveLength(2)
    for (const tab of opened) expect(await tab.evaluate(() => window.opener)).toBeNull()
  } finally {
    await app.close()
  }
})

for (const button of ['Sign in', 'Sign in later']) {
  test(`a sign-in pop-up answers its page and closes: ${button}`, async () => {
    const app = await launch()
    try {
      const window = await app.firstWindow()
      const location = await openLocation(app, window)
      await location.fill(`${origin}/site`)
      await location.press('Enter')
      const pageAt = async (path: string) => {
        const find = () => app.windows().find((page) => page.url() === `${origin}${path}`)
        await expect.poll(find).toBeTruthy()
        return find()!
      }
      const site = await pageAt('/site')
      await site.getByRole('button', { name: button, exact: true }).click()

      const popup = await pageAt('/sign-in')
      await expect(window.getByRole('button', { name: /^sign-in/ })).toBeVisible()
      expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(
        1,
      )
      expect(await popup.evaluate(() => 'require' in globalThis || 'process' in globalThis)).toBe(
        false,
      )
      await popup.getByRole('button', { name: 'Allow' }).click()

      // The page got the answer, and is shown again in place of the closed pop-up.
      await expect(site.getByRole('heading')).toHaveText('Signed in')
      await expect.poll(() => pageUrls(app)).toEqual([`${origin}/site`])
      await expect(window.getByRole('button', { name: /^site/ })).toBeVisible()
      await expect
        .poll(() =>
          app.evaluate(({ BrowserWindow, WebContentsView }) =>
            BrowserWindow.getAllWindows()[0]!.contentView.children.flatMap((view) =>
              view instanceof WebContentsView ? [view.webContents.getURL()] : [],
            ),
          ),
        )
        .toContain(`${origin}/site`)
    } finally {
      await app.close()
    }
  })
}

test('names itself to sites as plain Chrome, in requests and in the page', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const location = await openLocation(app, window)
    await location.fill(`${origin}/user-agent`)
    await location.press('Enter')
    await expect.poll(() => pageUrls(app)).toContain(`${origin}/user-agent`)

    const plainChrome = /\(KHTML, like Gecko\) Chrome\/[\d.]+ Safari\/[\d.]+$/
    expect(userAgents.get('/user-agent')).toMatch(plainChrome)
    const inPage = await app.evaluate(
      ({ webContents }, url) =>
        webContents
          .getAllWebContents()
          .find((contents) => contents.getURL() === url)!
          .executeJavaScript('navigator.userAgent') as Promise<string>,
      `${origin}/user-agent`,
    )
    expect(inPage).toBe(userAgents.get('/user-agent'))
  } finally {
    await app.close()
  }
})
