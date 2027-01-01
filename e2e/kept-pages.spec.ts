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

let server: Server
let origin: string
/** The requests for each path, with what they told of where they came from. */
let requests: { path: string; referrer: string; cookies: string; site: string }[] = []
const count = (path: string) => requests.filter((request) => request.path === path).length

/** A second of a quiet tone, as a player loops it. */
const tone = () => {
  const samples = 8000
  const wav = Buffer.alloc(44 + samples, 128)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(36 + samples, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(8000, 24)
  wav.writeUInt32LE(8000, 28)
  wav.writeUInt16LE(1, 32)
  wav.writeUInt16LE(8, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(samples, 40)
  for (let n = 0; n < samples; n++) wav[44 + n] = 128 + Math.round(40 * Math.sin(n / 3))
  return wav
}

const pages: Record<string, string> = {
  '/player': `<title>Player</title><video id="player" src="/tone.wav" loop controls></video>
    <input id="note"><a href="/next">next</a><a href="/file">file</a>
    <a href="/handled" onclick="event.preventDefault(); document.title = 'Handled'">handled</a>
    <div style="height:3000px"></div>`,
  '/next': `<title>Next</title><a href="/last">last</a>
    <button onclick="history.back()">Back to the player</button>
    <form action="/found"><input name="q"><button>Search</button></form>`,
  '/found': '<title>Found</title>',
  '/last': '<title>Last</title>',
  '/many': Array.from({ length: 10 }, (_, n) => `<a href="/n${n}">number ${n}</a>`).join(' '),
}

test.beforeAll(async () => {
  server = createServer((request, response) => {
    const path = request.url!.split('?')[0]!
    const { referer = '', cookie = '', 'sec-fetch-site': site = '' } = request.headers
    requests.push({ path, referrer: referer, cookies: cookie, site: String(site) })
    if (path === '/tone.wav') {
      response.writeHead(200, { 'content-type': 'audio/wav' })
      return void response.end(tone())
    }
    if (path === '/file') {
      response.writeHead(200, { 'content-disposition': 'attachment; filename="file.txt"' })
      return void response.end('file')
    }
    response.writeHead(200, {
      'content-type': 'text/html',
      'set-cookie': 'strict=1; SameSite=Strict',
    })
    response.end(`<!doctype html>${pages[path] ?? `<title>Page ${path}</title>`}`)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => {
  server.closeAllConnections()
  return new Promise<void>((resolve) => server.close(() => resolve()))
})

async function open(path: string) {
  requests = []
  const app = await electron.launch({ args: [...args, `--user-data-dir=${newProfile()}`], env })
  const window = await app.firstWindow()
  const prompt = window.getByRole('textbox', { name: 'Prompt' })
  await prompt.fill(`${origin}${path}`)
  await prompt.press('Enter')
  return { app, window, page: await pageAt(app, path) }
}
async function pageAt(app: ElectronApplication, path: string): Promise<Page> {
  const find = () => app.windows().find((page) => page.url() === `${origin}${path}`)
  await expect.poll(find).toBeTruthy()
  await expect.poll(() => inView(app)).toBe(path)
  return find()!
}
/** The path of the page the window shows. */
const inView = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const views = BrowserWindow.getAllWindows()[0]!.contentView.children
    const [view] = views.filter((child) => 'webContents' in child) as Electron.WebContentsView[]
    const url = view?.webContents.getURL()
    return url ? new URL(url).pathname : null
  })
const tree = (window: Page) => window.getByRole('tree')
const time = (page: Page) =>
  page.evaluate(() => document.querySelector<HTMLMediaElement>('#player')!.currentTime)

test('a page of the history is there as it was left, its player still playing', async () => {
  const { app, window, page } = await open('/player')
  try {
    await page.locator('#note').fill('half typed')
    await page.evaluate(() => {
      scrollTo(0, 700)
      sessionStorage.setItem('kept', 'yes')
      const player = document.querySelector<HTMLMediaElement>('#player')!
      Object.assign(window, { born: 'first' })
      return player.play()
    })
    await page.getByRole('link', { name: 'next' }).evaluate((link) => link.scrollIntoView())
    await page.evaluate(() => scrollTo(0, 5))
    await page.getByRole('link', { name: 'next' }).click()
    const next = await pageAt(app, '/next')
    await expect(tree(window).getByRole('treeitem')).toHaveCount(2)

    // The same request as ever, and nothing that leads back to the page before.
    const request = requests.find(({ path }) => path === '/next')!
    expect(request).toMatchObject({
      referrer: `${origin}/player`,
      cookies: 'strict=1',
      site: 'same-origin',
    })
    expect(count('/next')).toBe(1)
    const seen = await next.evaluate(() => [window.opener, sessionStorage.getItem('kept')])
    expect(seen).toEqual([null, 'yes'])

    // It plays on, and the tab's speaker tells and mutes it.
    const before = await time(page)
    await expect.poll(() => time(page)).not.toBe(before)
    const speaker = window.locator('.ribbon [name="mute"]')
    await expect(speaker).toHaveClass(/active/)
    const muted = () =>
      app.evaluate(
        ({ webContents }, url) =>
          webContents
            .getAllWebContents()
            .find((contents) => contents.getURL() === url)!
            .isAudioMuted(),
        page.url(),
      )
    await speaker.click()
    await expect.poll(muted).toBe(true)
    await speaker.click()
    await expect.poll(muted).toBe(false)

    // By the list…
    await tree(window).getByText('Player').click()
    await pageAt(app, '/player')
    const state = () =>
      page.evaluate(() => [
        (window as unknown as { born?: string }).born,
        document.querySelector<HTMLInputElement>('#note')!.value,
        scrollY,
        document.querySelector<HTMLMediaElement>('#player')!.paused,
      ])
    expect(await state()).toEqual(['first', 'half typed', 5, false])
    // …and by back and forward.
    await window.evaluate('window.antimony.navigation.forward()')
    await expect.poll(() => inView(app)).toBe('/next')
    await next.getByRole('button', { name: 'Back to the player' }).click()
    await expect.poll(() => inView(app)).toBe('/player')
    expect(await state()).toEqual(['first', 'half typed', 5, false])
    expect([count('/player'), count('/next')]).toEqual([1, 1])
    await expect(tree(window).getByRole('treeitem')).toHaveCount(2)
  } finally {
    await app.close()
  }
})

test('downloads, forms and links a page handles itself leave the page in place', async () => {
  const { app, window, page } = await open('/player')
  try {
    await page.getByRole('link', { name: 'handled' }).click()
    await expect(page).toHaveTitle('Handled')
    await app.evaluate(({ session }) =>
      session
        .fromPartition('persist:browsing')
        .once('will-download', (event) => event.preventDefault()),
    )
    await page.getByRole('link', { name: 'file' }).click()
    await expect.poll(() => count('/file')).toBe(1)
    await expect
      .poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().length))
      .toBe(2)
    expect(await inView(app)).toBe('/player')
    await page.getByRole('link', { name: 'next' }).click()
    const next = await pageAt(app, '/next')
    await next.getByRole('button', { name: 'Search' }).click()
    await expect(next).toHaveTitle('Found')
    await expect(tree(window).getByRole('treeitem')).toHaveCount(3)
    // The form's page went with it, so it opens anew (from the cache, like back); the results stay.
    await tree(window).getByText('Next', { exact: true }).click()
    await expect.poll(() => inView(app)).toBe('/next')
    await expect(next).toHaveTitle('Found')
    await tree(window).getByText('Found').click()
    await expect.poll(() => inView(app)).toBe('/found')
    expect(count('/found')).toBe(1)
  } finally {
    await app.close()
  }
})

test('closing a page of the history ends it, and only the last eight stay loaded', async () => {
  const { app, window, page } = await open('/many')
  try {
    const urls = () =>
      app.evaluate(({ webContents }) =>
        webContents
          .getAllWebContents()
          .map((contents) => contents.getURL())
          .filter((url) => url.startsWith('http'))
          .map((url) => new URL(url).pathname)
          .sort(),
      )
    const many = tree(window).getByRole('treeitem').first()
    for (let n = 0; n < 10; n++) {
      await page.getByRole('link', { name: `number ${n}` }).click()
      await expect.poll(() => inView(app)).toBe(`/n${n}`)
      await many.click()
      await expect.poll(() => inView(app)).toBe('/many')
    }
    expect(count('/many')).toBe(1)
    await expect
      .poll(urls)
      .toEqual(['/many', '/n2', '/n3', '/n4', '/n5', '/n6', '/n7', '/n8', '/n9'])
    await tree(window).getByText('Page /n0').click()
    await expect.poll(() => inView(app)).toBe('/n0')
    expect(count('/n0')).toBe(2)

    const last = tree(window).getByRole('treeitem').filter({ hasText: 'Page /n9' })
    await last.hover()
    await last.getByRole('button', { name: /^Close/ }).click()
    await expect.poll(urls).not.toContain('/n9')
  } finally {
    await app.close()
  }
})
