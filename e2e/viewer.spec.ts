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
const env = { ...process.env, CLAUDE_CLI_PATH: join(tmpdir(), 'no-such-claude-cli') }

const long = 'Bread needs flour, water, salt and time, and most of all patience. '.repeat(6)
const article = (title: string, next: string) => `<!doctype html><title>${title}</title>
<style>html, body { height: 100%; } body { font: 11px serif; } div { color: red !important; }
  .top { position: fixed; z-index: 2147483647; }</style>
<header class="top"><h2>Bakery Times</h2></header><nav><a href="/">Menu entry</a></nav>
<div class="layout has-sidebar"><div class="story"><h1>${title}</h1>
<p>${long}<img src="/picture.svg" alt="A loaf"></p><p onclick="document.title='clicked'">${long} <a href="${next}">The next story</a></p>
<p><a href="#notes">To the notes</a></p>
<p style="display:none">Hidden words</p><script>document.title += '!'</script>
<table><tr><th>Flour</th><td>500 g</td></tr></table><div style="height:3000px"></div>
<h2 id="notes">Notes</h2><p>${long}</p></div>
<div class="sidebar"><p>Sidebar words</p></div></div><footer>Imprint</footer>`

let server: Server
let origin: string

test.beforeAll(async () => {
  server = createServer((request, response) => {
    if (request.url === '/picture.svg') {
      response.writeHead(200, { 'content-type': 'image/svg+xml' })
      response.end('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"></svg>')
      return
    }
    if (request.url === '/list') {
      response.writeHead(200, { 'content-type': 'text/html' })
      response.end(`<!doctype html><title>Loaves</title><div>Outside the main part</div>
<main><h1>Loaves</h1><ul>${'<li><a href="/one">A loaf</a></li>'.repeat(20)}</ul>
<div class="share">Share this</div></main>`)
      return
    }
    response.writeHead(200, {
      'content-type': 'text/html',
      // The strictest a site can be: the viewer's own styles still have to apply.
      ...(request.url === '/two' && { 'content-security-policy': "default-src 'none'" }),
    })
    response.end(
      request.url === '/one'
        ? article('Sourdough', '/two')
        : request.url === '/two'
          ? article('Rye', '/form')
          : '<!doctype html><title>Form</title><form><input aria-label="Name"></form>',
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

/** Runs an expression in the viewer's isolated world; `root` is its shadow root, or undefined. */
const inViewer = (app: ElectronApplication, expression: string) =>
  app.evaluate(({ BrowserWindow }, code) => {
    const view = BrowserWindow.getAllWindows()[0]!.contentView.children[0]
    const { webContents } = view as Electron.WebContentsView
    // A page that goes away meanwhile never answers.
    return Promise.race([
      webContents.executeJavaScriptInIsolatedWorld(1005, [{ code }]),
      new Promise<null>((resolve) =>
        setTimeout(() => {
          resolve(null)
        }, 2000),
      ),
    ])
  }, `(() => { const root = globalThis.antimonyViewer?.shadow; return ${expression} })()`)

const pressF9 = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const view = BrowserWindow.getAllWindows()[0]!.contentView.children[0]
    const { webContents } = view as Electron.WebContentsView
    webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F9' })
    webContents.sendInputEvent({ type: 'keyUp', keyCode: 'F9' })
  })

const opened = async (app: ElectronApplication, path: string): Promise<Page> => {
  const find = () => app.windows().find((candidate) => candidate.url() === `${origin}${path}`)
  await expect.poll(find).toBeTruthy()
  return find()!
}

/** The chrome UI: after a restart the restored page can appear before it. */
const chromeWindow = async (app: ElectronApplication): Promise<Page> => {
  const find = () => app.windows().find((candidate) => candidate.url().startsWith('file:'))
  await expect.poll(find).toBeTruthy()
  return find()!
}

test('F9 shows the page simplified, with the chosen looks, and as it was again', async () => {
  // The tab open at startup is there before the viewer is registered.
  const profile = newProfile({ home: `${origin}/form` })
  let app = await electron.launch({ args: [...args, `--user-data-dir=${profile}`], env })
  const visit = async (path: string) => {
    const window = await chromeWindow(app)
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    await prompt.fill(`${origin}${path}`)
    await prompt.press('Enter')
    return { window, page: await opened(app, path) }
  }
  const text = () => inViewer(app, `root?.querySelector('article').textContent ?? ''`)
  const looks = () =>
    inViewer(
      app,
      `(() => { const main = root?.querySelector('main'); if (!main) return null
        const { fontFamily, fontSize, backgroundColor, color } = getComputedStyle(main)
        return { fontFamily, fontSize, backgroundColor, color,
          column: root.querySelector('p').getBoundingClientRect().width } })()`,
    )
  try {
    const { window, page } = await visit('/one')
    await expect(page.getByText('Imprint')).toBeAttached()
    const button = window.locator('.ribbon').getByRole('button', { name: 'Viewer mode' })
    const bar = window.getByRole('region', { name: 'Viewer settings' })
    await expect(button).toHaveAttribute('aria-pressed', 'false')
    await expect(bar).toBeHidden()
    await page.evaluate(() => scrollTo(0, 200))

    await pressF9(app)
    await expect(bar).toBeVisible()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(text).toContain('Bread needs flour')
    const shown = await text()
    expect(shown).toContain('500 g')
    for (const extra of ['Menu entry', 'Sidebar', 'Imprint', 'Hidden words', 'document.title']) {
      expect(shown).not.toContain(extra)
    }
    // Neither handlers of the page nor access to the copy.
    expect(await inViewer(app, `root.querySelectorAll('[onclick], script, style').length`)).toBe(0)
    expect(await page.evaluate(() => document.querySelector('[popover]')!.shadowRoot)).toBeNull()

    await expect.poll(() => inViewer(app, `root.querySelector('img')?.naturalWidth`)).toBe(200)

    await bar.getByRole('combobox', { name: 'Font' }).selectOption('Verdana')
    await bar.getByRole('button', { name: 'Black' }).click()
    await bar.getByRole('button', { name: 'Larger text' }).click()
    await expect.poll(looks).toMatchObject({
      fontFamily: expect.stringContaining('Verdana'),
      fontSize: '19px',
      backgroundColor: 'rgb(0, 0, 0)',
      color: 'rgb(232, 234, 236)',
    })
    await bar.getByRole('slider', { name: 'Width' }).fill('40')
    await expect.poll(async () => (await looks()).column).toBeLessThan(560)
    const narrow = (await looks()).column
    await bar.getByRole('slider', { name: 'Width' }).fill('45')
    await expect.poll(async () => (await looks()).column).toBeGreaterThan(narrow)

    // Links to parts of the page scroll there; find in page finds the copy only.
    await inViewer(app, `root.querySelector('a[href$="#notes"]').click()`)
    await expect
      .poll(() => inViewer(app, `root.querySelector('main').scrollTop`))
      .toBeGreaterThan(100)
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.getMenuItemById('find')!.click())
    await window.getByRole('textbox', { name: 'Find in page' }).fill('500 g')
    await expect(window.locator('.find-count')).toHaveText('1 of 1')

    // The page changes itself: the copy follows.
    await page.evaluate(() => document.querySelector('.story p')!.prepend('Breaking news. '))
    await expect.poll(text).toContain('Breaking news.')

    // It stays on from page to page, also under a strict content security policy.
    await inViewer(app, `[...root.querySelectorAll('a')].find(a => a.pathname === '/two').click()`)
    await opened(app, '/two')
    await expect.poll(text).toContain('Rye')
    await expect.poll(looks).toMatchObject({ fontSize: '19px', backgroundColor: 'rgb(0, 0, 0)' })
    await inViewer(app, `[...root.querySelectorAll('a')].find(a => a.pathname === '/form').click()`)
    await opened(app, '/form')
    await expect(bar.getByRole('status')).toContainText('Nothing to simplify')

    await bar.getByRole('button', { name: 'Exit' }).click()
    await expect(bar).toBeHidden()
  } finally {
    await app.close()
  }

  // The looks are kept, and leaving gives the page back as it was.
  app = await electron.launch({ args: [...args, `--user-data-dir=${profile}`], env })
  try {
    const { page } = await visit('/one')
    await expect(page.getByText('Imprint')).toBeAttached()
    await page.evaluate(() => scrollTo(0, 200))
    await pressF9(app)
    await expect.poll(looks).toMatchObject({ fontSize: '19px', backgroundColor: 'rgb(0, 0, 0)' })
    expect(await page.evaluate(() => document.body.inert)).toBe(true)
    await pressF9(app)
    await expect.poll(() => page.evaluate(() => document.body.inert)).toBe(false)
    expect(
      await page.evaluate(() => [
        scrollY,
        document.documentElement.style.overflow,
        document.querySelectorAll('[popover]').length,
      ]),
    ).toEqual([200, '', 0])
  } finally {
    await app.close()
  }
})

test('a page that is no article shows its main part', async () => {
  const app = await electron.launch({ args: [...args, `--user-data-dir=${newProfile()}`], env })
  try {
    const window = await chromeWindow(app)
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    await prompt.fill(`${origin}/list`)
    await prompt.press('Enter')
    await expect((await opened(app, '/list')).getByText('Share this')).toBeAttached()
    await pressF9(app)
    const count = () => inViewer(app, `root?.querySelectorAll('li a').length`)
    await expect.poll(count).toBe(20)
    const text = await inViewer(app, `root.querySelector('article').textContent`)
    expect(text).not.toContain('Outside')
    expect(text).not.toContain('Share this')
  } finally {
    await app.close()
  }
})
