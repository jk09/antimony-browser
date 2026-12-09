import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test'
import { newProfile } from './profile'
import { badgeText, clickMenu, openPrompt } from './ui'

// Chromium refuses to run as root with its sandbox on (e.g. in containers); CI runs as a normal user.
const args = ['.', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])]

const pages: Record<string, string> = {
  '/article': `<!doctype html><title>Notes</title><nav><a href="/nav">Nav</a></nav>
    <article><h1>WAL</h1><p>Readers do not block writers.</p>
    <p>See <a href="/a">the first page</a>, <a href="/b#part">the second</a> and <a href="/missing">a gone one</a>.</p></article>`,
  '/a': '<!doctype html><title>Checkpoints</title><p>How checkpoints move pages back.</p>',
  '/b': '<!doctype html><title>Recovery</title><p>How a crash is recovered.</p>',
}

let server: Server
let origin: string
const cookies: (string | undefined)[] = []

test.beforeAll(async () => {
  server = createServer((request, response) => {
    const path = (request.url ?? '/').replace(/[?#].*$/, '')
    if (path === '/a' || path === '/b') cookies.push(request.headers.cookie)
    const body = pages[path]
    response.writeHead(body ? 200 : 404, {
      'content-type': 'text/html',
      'set-cookie': 'session=secret; Path=/',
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

/** Enters text in the prompt popup (it closes after an entry that has nothing more to say). */
async function enter(app: ElectronApplication, window: Page, text: string) {
  const prompt = await openPrompt(app, window)
  await prompt.fill(text)
  await prompt.press('Enter')
}

test('/link-summaries lists the linked pages with summaries on a result page', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const url = `${origin}/article`
    await enter(app, window, url)
    await expect.poll(() => app.windows().find((page) => page.url() === url)).toBeTruthy()
    const page = app.windows().find((candidate) => candidate.url() === url)!
    await page.waitForLoadState('load')
    const before = await page.evaluate(() => document.documentElement.outerHTML)

    await enter(app, window, '/page-access on')
    await enter(app, window, '/link-summaries')

    // A list to read: it goes to a background result page, and the badge says when it is ready.
    await expect
      .poll(() => badgeText(app), { timeout: 20_000 })
      .toMatch(/Result ready: “\/link-summaries”/)
    await clickMenu(app, 'prompt-show-result')
    const conversation = window.getByRole('region', { name: 'Result' })
    await expect(conversation).toContainText('Linked pages')
    await expect(conversation).toContainText('Fake summary of Checkpoints.')
    await expect(conversation).toContainText('Fake summary of Recovery.')
    await expect(conversation).toContainText('No summary')
    await expect(conversation).not.toContainText('Nav')
    // The page itself is never changed, and prefetching sends none of the site's cookies.
    expect(await page.evaluate(() => document.documentElement.outerHTML)).toBe(before)
    expect(cookies.filter(Boolean)).toEqual([])

    await conversation.getByRole('link', { name: 'the first page' }).click()
    await expect.poll(() => app.windows().some((p) => p.url() === `${origin}/a`)).toBe(true)
  } finally {
    await app.close()
  }
})
