import { writeFileSync } from 'node:fs'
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
const env = {
  ...process.env,
  CLAUDE_CLI_PATH: join(tmpdir(), 'no-such-claude-cli'),
  GH_PATH: join(tmpdir(), 'no-such-gh'),
}

let server: Server
let origin: string

const listen = (port = 0) =>
  new Promise<Server>((resolve) => {
    const created = createServer((request, response) => {
      const body =
        request.url === '/loop'
          ? '<!doctype html><title>Loop</title><script>setTimeout(() => { for (;;); }, 200)</script>'
          : `<!doctype html><title>Fine ${request.url}</title><h1>Fine</h1>`
      setTimeout(
        () => {
          response.writeHead(200, { 'content-type': 'text/html' })
          response.end(body)
        },
        request.url === '/slow' ? 5000 : 0,
      )
    })
    created.listen(port, '127.0.0.1', () => resolve(created))
  })
const close = (which: Server) =>
  new Promise<void>((resolve) => {
    which.close(() => resolve())
    which.closeAllConnections()
  })

test.beforeAll(async () => {
  server = await listen()
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => close(server))

/** Starts the app; native dialogs are recorded and answered with their second button. */
async function launch(profile = newProfile()) {
  const app = await electron.launch({ args: [...args, `--user-data-dir=${profile}`], env })
  const window = await app.firstWindow()
  await app.evaluate(({ dialog }) => {
    const popups: string[] = []
    Object.assign(globalThis, { popups })
    dialog.showMessageBox = (async (...all: unknown[]) => {
      const options = all.at(-1) as Electron.MessageBoxOptions
      popups.push(`${options.message}\n${options.detail ?? ''}`)
      return { response: 1, checkboxChecked: false }
    }) as typeof dialog.showMessageBox
  })
  await expect(window.getByRole('textbox', { name: 'Prompt' })).toBeVisible()
  return { app, window }
}
const popups = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as unknown as { popups: string[] }).popups)

async function go(window: Page, url: string) {
  const prompt = window.getByRole('textbox', { name: 'Prompt' })
  await prompt.fill(url)
  await prompt.press('Escape')
  await prompt.press('Enter')
}
/** Follows a link of the page, so the next page opens in the same stack (typed ones get their own). */
const follow = (app: ElectronApplication, url: string) =>
  app.evaluate(({ BrowserWindow }, target) => {
    const view = BrowserWindow.getAllWindows()[0]!.contentView.children.find(
      (child) => 'webContents' in child,
    ) as Electron.WebContentsView
    void view.webContents
      .executeJavaScript(`setTimeout(() => location.assign(${JSON.stringify(target)}))`, true)
      .catch(() => {})
  }, url)
/** The page's address, and whether it is in view. */
const page = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const view = BrowserWindow.getAllWindows()[0]!.contentView.children.find(
      (child) => 'webContents' in child,
    ) as Electron.WebContentsView | undefined
    return view && { title: view.webContents.getTitle(), visible: view.getVisible() }
  })

test('a page that can’t load says why, tries again and leads back', async () => {
  const down = await listen()
  const { port } = down.address() as AddressInfo
  await close(down)
  const { app, window } = await launch()
  try {
    await go(window, `${origin}/first`)
    await expect.poll(() => page(app)).toEqual({ title: 'Fine /first', visible: true })

    await follow(app, 'http://no-such-host.invalid/')
    const heading = window.getByRole('heading', { level: 1 })
    await expect(heading).toHaveText('Can’t find no-such-host.invalid')
    expect((await page(app))?.visible).toBe(false)
    await window.getByRole('button', { name: 'Go back' }).click()
    await expect.poll(() => page(app)).toEqual({ title: 'Fine /first', visible: true })
    await expect(heading).toBeHidden()

    await go(window, `http://127.0.0.1:${port}/later`)
    await expect(heading).toHaveText(`127.0.0.1:${port} refused the connection`)
    const back = await listen(port)
    await window.getByRole('button', { name: 'Try again' }).click()
    await expect.poll(() => page(app)).toEqual({ title: 'Fine /later', visible: true })
    await close(back)
  } finally {
    await app.close()
  }
})

test('a stuck page can be left, a slow one is waited for', async () => {
  const { app, window } = await launch()
  try {
    await go(window, `${origin}/slow`)
    await expect
      .poll(() => page(app), { timeout: 12_000 })
      .toEqual({ title: 'Fine /slow', visible: true })
    await follow(app, `${origin}/loop`)
    await expect.poll(async () => (await page(app))?.title).toBe('Loop')
    await window.waitForTimeout(500)
    await window.evaluate('window.antimony.navigation.back()')
    // The wait of /slow again, after the stuck page was ended.
    await expect
      .poll(() => page(app), { timeout: 15_000 })
      .toEqual({ title: 'Fine /slow', visible: true })
    // Ended on purpose: nothing to report.
    expect(await popups(app)).toEqual([])
  } finally {
    await app.close()
  }
})

test('a crashed page offers to reload; a crashed chrome UI comes back by itself', async () => {
  const { app, window } = await launch()
  try {
    await go(window, `${origin}/page`)
    await expect.poll(() => page(app)).toEqual({ title: 'Fine /page', visible: true })
    await app.evaluate(({ webContents }) =>
      webContents
        .getAllWebContents()
        .find((contents) => contents.getURL().endsWith('/page'))!
        .forcefullyCrashRenderer(),
    )
    await expect(window.getByRole('heading', { level: 1 })).toHaveText('This page crashed')
    await window.getByRole('alert').getByRole('button', { name: 'Reload page' }).click()
    await expect.poll(() => page(app)).toEqual({ title: 'Fine /page', visible: true })

    // Playwright's page is lost with the renderer, so look from the main process.
    await app.evaluate(({ BrowserWindow }) => {
      const { webContents } = BrowserWindow.getAllWindows()[0]!
      const back = new Promise<void>((resolve) => webContents.once('did-finish-load', resolve))
      webContents.forcefullyCrashRenderer()
      return back
    })
    await expect
      .poll(() =>
        app.evaluate(
          ({ BrowserWindow }) =>
            BrowserWindow.getAllWindows()[0]!.webContents.executeJavaScript(
              'document.querySelector("textarea") ? document.body.innerText : ""',
            ) as Promise<string>,
        ),
      )
      .toContain('Fine /page')
    expect(await page(app)).toEqual({ title: 'Fine /page', visible: true })
  } finally {
    await app.close()
  }
})

test('damaged stacks are announced with the place of the file', async () => {
  const profile = newProfile()
  writeFileSync(join(profile, 'stacks.json'), '{"version": 2, "home": null, broken')
  // The dialog opens with the window, before a test could replace it from outside.
  const preload = join(profile, 'record-dialogs.cjs')
  writeFileSync(
    preload,
    `const { dialog } = require('electron'); globalThis.popups = []
     dialog.showMessageBox = async (...all) => {
       const { message, detail } = all.at(-1)
       globalThis.popups.push(message + '\\n' + detail)
       return { response: 0 }
     }`,
  )
  const app = await electron.launch({
    args: ['-r', preload, ...args, `--user-data-dir=${profile}`],
    env,
  })
  try {
    await expect.poll(async () => (await popups(app))?.[0]).toContain('your open stacks')
    expect((await popups(app))[0]).toContain('stacks.corrupt-')
  } finally {
    await app.close()
  }
})
