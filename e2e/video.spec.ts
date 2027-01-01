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
// No Claude Code CLI: these tests never reach a model.
const env = { ...process.env, CLAUDE_CLI_PATH: join(tmpdir(), 'no-such-claude-cli') }

const player = `<!doctype html><title>Player</title><body style="margin:0">
  <video style="width:300px;height:150px;background:black"></video>
  <button onclick="document.querySelector('video').requestFullscreen()">Full screen</button>`

let server: Server
let origin: string

test.beforeAll(async () => {
  server = createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html' })
    response.end(
      request.url === '/embedded'
        ? '<!doctype html><title>Embedded</title><iframe src="/" allow="fullscreen" width="500" height="300"></iframe>'
        : player,
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

/** Starts the app, opens `path` and returns its page and how the window shows it. */
async function openPlayer(path: string) {
  const app = await electron.launch({ args: [...args, `--user-data-dir=${newProfile()}`], env })
  const chromeUi = await app.firstWindow()
  await expect(chromeUi.getByRole('textbox', { name: 'Prompt' })).toBeVisible()
  await chromeUi.evaluate(`window.antimony.navigation.go('${origin + path}')`)
  let page: Page | undefined
  await expect(async () => {
    page = app.windows().find((candidate) => candidate.url() === origin + path)
    expect(page).toBeDefined()
  }).toPass()
  /** 'screen': the page covers a full-screen window; 'area': neither; else what is wrong. */
  const shown = () =>
    app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows()[0]!
      const [width, height] = main.getContentSize()
      const box = main.contentView.children[0]?.getBounds()
      const covers = box?.x === 0 && box.y === 0 && box.width === width && box.height === height
      if (covers !== main.isFullScreen()) return covers ? 'covered window' : 'window alone'
      return covers ? 'screen' : 'area'
    })
  return { app, chromeUi, page: page!, shown }
}

/** Playwright's own keys reach the page past the browser, which is who leaves full screen. */
const pressEscape = (app: ElectronApplication, url: string) =>
  app.evaluate(({ webContents }, address) => {
    const contents = webContents.getAllWebContents().find((c) => c.getURL() === address)!
    contents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
    contents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
  }, url)

test('a video fills the screen until Escape, F11 or the find bar', async () => {
  const { app, page, shown } = await openPlayer('/')
  try {
    const button = page.getByRole('button', { name: 'Full screen' })
    const inFullScreen = () => page.evaluate(() => document.fullscreenElement !== null)
    const leave = {
      escape: () => pressEscape(app, page.url()),
      // What F11 does.
      f11: () =>
        app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setFullScreen(false)),
      find: () =>
        app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.getMenuItemById('find')!.click()),
    }
    for (const [how, leaves] of Object.entries(leave)) {
      await button.click()
      await expect.poll(shown, how).toBe('screen')
      await leaves()
      await expect.poll(shown, how).toBe('area')
      await expect.poll(inFullScreen, how).toBe(false)
    }
  } finally {
    await app.close()
  }
})

test('an embedded player fills the screen, and closing or leaving its tab gives it back', async () => {
  const { app, chromeUi, page, shown } = await openPlayer('/embedded')
  try {
    const button = page.frameLocator('iframe').getByRole('button', { name: 'Full screen' })
    const tab = await chromeUi.evaluate<string>(
      'window.antimony.stacks.state().then((state) => state.current.id)',
    )
    await button.click()
    await expect.poll(shown).toBe('screen')

    await chromeUi.evaluate('window.antimony.stacks.create()')
    await expect.poll(shown).toBe('area')
    await chromeUi.evaluate(`window.antimony.stacks.switch('${tab}')`)
    await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBe(null)
    expect(await shown()).toBe('area')

    await button.click()
    await expect.poll(shown).toBe('screen')
    await chromeUi.evaluate(`window.antimony.stacks.close('${tab}')`)
    await expect.poll(shown).toBe('area')
  } finally {
    await app.close()
  }
})
