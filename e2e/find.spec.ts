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

test.beforeAll(async () => {
  server = createServer(async (request, response) => {
    if (request.url === '/slow') await new Promise((resolve) => setTimeout(resolve, 1500))
    response.writeHead(200, { 'content-type': 'text/html' })
    response.end(
      '<!doctype html><title>Animals</title><p>A cat, a CAT.</p><div style="height:4000px"></div><p>The last cat.</p>',
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

/** Presses a key in the page of the browser window, or of the stack's own window. */
const pressInPage = (app: ElectronApplication, keyCode: string, ctrl: boolean, own = false) =>
  app.evaluate(
    ({ BrowserWindow }, { keyCode, ctrl, own }) => {
      const window = BrowserWindow.getAllWindows().find(
        (candidate) => candidate.webContents.getURL().includes('view=stack') === own,
      )!
      const { webContents } = window.contentView.children[0] as Electron.WebContentsView
      const modifiers: 'control'[] = ctrl ? ['control'] : []
      webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
      webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
    },
    { keyCode, ctrl, own },
  )

const pageBox = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]!
    const view = window.contentView.children[0] as Electron.WebContentsView
    return { ...view.getBounds(), focused: view.webContents.isFocused() }
  })

const opened = async (app: ElectronApplication, path: string) => {
  const find = () => app.windows().find((candidate) => candidate.url() === `${origin}${path}`)
  await expect.poll(find).toBeTruthy()
  return find()!
}

const parts = (window: Page) => ({
  bar: window.getByRole('search', { name: 'Find in page' }),
  box: window.getByRole('textbox', { name: 'Find in page' }),
  count: window.locator('.find-count'),
})

test('Ctrl+F finds text in the page, steps through the matches and closes with Escape', async () => {
  const app = await electron.launch({ args: [...args, `--user-data-dir=${newProfile()}`], env })
  try {
    const window = await app.firstWindow()
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    await prompt.fill(`${origin}/one`)
    await prompt.press('Enter')
    const page = await opened(app, '/one')
    await expect(page.getByText('The last cat.')).toBeAttached()
    const { bar, box, count } = parts(window)
    await expect.poll(async () => (await pageBox(app)).focused).toBe(true)
    const before = await pageBox(app)

    await pressInPage(app, 'F', true)
    await expect(box).toBeFocused()
    // The bar takes its height from the bottom of the page; the page's top stays where it was.
    const height = (await bar.boundingBox())!.height
    await expect
      .poll(() => pageBox(app))
      .toEqual({ ...before, height: before.height - height, focused: false })

    await window.keyboard.type('cat')
    await expect(count).toHaveText('1 of 3')
    // Searching leaves the keyboard in the bar.
    expect((await pageBox(app)).focused).toBe(false)
    await expect(box).toHaveValue('cat')
    await box.press('Enter')
    await expect(count).toHaveText('2 of 3')
    expect(await page.evaluate(() => scrollY)).toBe(0)
    await box.press('Enter')
    await expect(count).toHaveText('3 of 3')
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(1000)
    await box.press('Enter')
    await expect(count).toHaveText('1 of 3')
    await box.press('Shift+Enter')
    await expect(count).toHaveText('3 of 3')
    await pressInPage(app, 'F3', false)
    await expect(count).toHaveText('1 of 3')

    await box.fill('dog')
    await expect(count).toHaveText('No matches')
    await box.fill('last cat')
    await expect(count).toHaveText('1 of 1')

    // Closed, the match stays selected and the page has its size and the keyboard back.
    await box.press('Escape')
    await expect(bar).toBeHidden()
    await expect.poll(() => pageBox(app)).toEqual(before)
    await expect.poll(() => page.evaluate(() => String(getSelection()))).toBe('last cat')

    // Opened again it has the last text; another page closes it.
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.getMenuItemById('find')!.click())
    await expect(count).toHaveText('1 of 1')
    await expect(box).toHaveValue('last cat')
    await page.evaluate(() => void (location.href = '/two'))
    await opened(app, '/two')
    await expect(bar).toBeHidden()

    // Opened while the next page is on its way, it searches that one.
    const two = await opened(app, '/two')
    await two.evaluate(() => void (location.href = '/slow'))
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) => {
          const view = BrowserWindow.getAllWindows()[0]!.contentView.children[0]
          return (view as Electron.WebContentsView).webContents.isLoadingMainFrame()
        }),
      )
      .toBe(true)
    await pressInPage(app, 'F', true)
    await expect(box).toBeFocused()
    await window.keyboard.type('cat')
    await opened(app, '/slow')
    await expect(count).toHaveText('1 of 3')
  } finally {
    await app.close()
  }
})

test('a stack’s own window finds text in its own page', async () => {
  const app = await electron.launch({ args: [...args, `--user-data-dir=${newProfile()}`], env })
  try {
    const window = await app.firstWindow()
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    await prompt.fill(`${origin}/one`)
    await prompt.press('Enter')
    await opened(app, '/one')
    await expect(window.getByRole('treeitem')).toHaveCount(1)
    await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()!.getMenuItemById('stacks-window')!.click(),
    )
    const ownWindow = () =>
      app.windows().find((candidate) => candidate.url().includes('view=stack'))
    await expect.poll(ownWindow).toBeTruthy()
    const own = ownWindow()!
    await expect(own.getByRole('treeitem')).toHaveCount(1)

    await pressInPage(app, 'F', true, true)
    const { box, count } = parts(own)
    await expect(box).toBeFocused()
    await own.keyboard.type('cat')
    await expect(count).toHaveText('1 of 3')
    await expect(parts(window).bar).toBeHidden()
  } finally {
    await app.close()
  }
})
