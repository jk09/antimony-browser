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

// Chromium refuses to run as root with its sandbox on (e.g. in containers); CI runs as a normal user.
const args = ['.', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])]

let server: Server
let origin: string

test.beforeAll(async () => {
  server = createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html' })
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

/** Clicks File → Prompt… until the prompt shows (the UI subscribes after it loads). */
async function openLocation(app: ElectronApplication, window: Page) {
  const location = window.getByRole('textbox', { name: 'Prompt' })
  await expect(async () => {
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.getMenuItemById('prompt')!.click())
    await expect(location).toBeFocused({ timeout: 1000 })
  }).toPass()
  return location
}

test('File → Prompt… (Ctrl+L) loads a typed URL in the page view', async () => {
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

    // Ctrl+Alt+B hides the panel (it has no close button); Ctrl+L brings it back.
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

test('the address bar over the page shows, copies and changes the address', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const location = await openLocation(app, window)
    await location.fill(`${origin}/hello`)
    await location.press('Enter')
    const display = window.getByRole('button', { name: `Page address: ${origin}/hello` })
    await expect(display).toBeVisible()

    // The page view starts right below the bar, also while the address is edited.
    const bounds = () =>
      app.evaluate(({ BrowserWindow }) => {
        const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children
        return view!.getBounds()
      })
    const bar = (await window.locator('.address-bar').boundingBox())!
    expect(bar.y).toBe(0)
    await expect.poll(async () => (await bounds()).y).toBe(bar.height)
    const before = await bounds()

    // The copy icon is there without opening the text box, and one click copies.
    const readClipboard = () => app.evaluate(({ clipboard }) => clipboard.readText())
    await app.evaluate(({ clipboard }) => clipboard.clear())
    await window.getByRole('button', { name: 'Copy address' }).click()
    await expect(window.getByRole('button', { name: 'Address copied' })).toBeVisible()
    expect(await readClipboard()).toBe(`${origin}/hello`)
    await expect(display).toBeVisible()

    await display.click()
    const box = window.getByRole('textbox', { name: 'Page address' })
    await expect(box).toBeFocused()
    await expect(box).toHaveValue(`${origin}/hello`)
    await app.evaluate(({ clipboard }) => clipboard.clear())
    await window.getByRole('button', { name: 'Copy address' }).click()
    await expect(window.getByRole('button', { name: 'Address copied' })).toBeVisible()
    expect(await readClipboard()).toBe(`${origin}/hello`)
    expect(await bounds()).toEqual(before)

    // Leaving by clicking the page isn't tested here: Playwright emulates focus, so nothing blurs.
    await box.fill('half typed')
    await box.press('Escape')
    await expect(display).toBeFocused()

    await display.click()
    await box.fill(`${origin}/links`)
    await box.press('Enter')
    await expect.poll(() => pageUrls(app)).toEqual([`${origin}/links`])
    await expect(
      window.getByRole('button', { name: `Page address: ${origin}/links` }),
    ).toBeVisible()

    // A long address is cut off; it doesn't take room from the panels.
    const long = `${origin}/hello?q=${'long'.repeat(200)}`
    await window.locator('.address-bar').click()
    await box.fill(long)
    await box.press('Enter')
    await expect(window.getByRole('button', { name: `Page address: ${long}` })).toBeVisible()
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
    await page.getByRole('link', { name: 'New window' }).click()

    // The first tab keeps its page; the new one is shown instead. No window is created.
    await expect
      .poll(async () => (await pageUrls(app)).sort())
      .toEqual([`${origin}/hello`, `${origin}/links`])
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
    await expect(window.getByRole('button', { name: /^@test-page/ })).toBeVisible()
  } finally {
    await app.close()
  }
})
