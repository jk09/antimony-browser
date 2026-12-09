import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test } from '@playwright/test'
import { newProfile } from './profile'
import { badgeText, clickMenu, openPrompt, pageUrls, showPanel } from './ui'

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

// No Claude Code CLI: these tests never reach a model.
const env = { ...process.env, CLAUDE_CLI_PATH: join(tmpdir(), 'no-such-claude-cli') }

// A fresh profile per launch, so prompt history and settings don't leak between tests.
const launch = () =>
  electron.launch({
    args: [...args, `--user-data-dir=${newProfile()}`],
    env,
  })

test('File → Prompt… (Ctrl+L) loads a typed URL in the page view', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    // The prompt is a popup, opened on demand.
    await expect(window.getByRole('textbox', { name: 'Prompt' })).toHaveCount(0)

    const location = await openPrompt(app, window)
    await location.fill(`${origin}/hello`)
    await location.press('Enter')

    await expect.poll(() => pageUrls(app)).toContain(`${origin}/hello`)
    // The popup closes; like an address bar: the page gets the keyboard after Enter.
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) => {
          const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children
          return (view as Electron.WebContentsView).webContents.isFocused()
        }),
      )
      .toBe(true)

    await expect(location).toHaveCount(0)

    // Opened again, it is empty; Ctrl+L again (or Escape) closes it.
    await expect(await openPrompt(app, window)).toHaveValue('')
    await clickMenu(app, 'prompt')
    await expect(location).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('text that is not a web address goes to the assistant, which needs the Claude Code CLI', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const location = await openPrompt(app, window)
    await location.fill('file:///etc/passwd')
    await location.press('Enter')

    // The run stays in place: the popup closes and the corner badge says how it ended.
    await expect(location).toHaveCount(0)
    await expect.poll(() => badgeText(app)).toContain('Claude Code CLI not found')
    // No tab is created until a page is loaded.
    expect(await pageUrls(app)).toEqual([])

    // Escape closes the popup.
    await (await openPrompt(app, window)).press('Escape')
    await expect(location).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('links that open a new window open a new tab and stack', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const location = await openPrompt(app, window)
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
    await showPanel(app, window)
    await expect(window.getByRole('button', { name: /@test-page/ })).toBeVisible()
  } finally {
    await app.close()
  }
})
