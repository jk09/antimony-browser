import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test'
import { MENU_BAR, newProfile } from './profile'

const args = ['.', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])]
let server: Server
let origin: string

test.beforeAll(async () => {
  server = createServer((_request, response) => {
    response.setHeader('content-type', 'text/html')
    response.end('<!doctype html><title>Form</title><input id="field" value="page text" autofocus>')
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => server.close())

const chromeUi = async (app: ElectronApplication): Promise<Page> => {
  const find = () => app.windows().find((each) => each.url().includes('/renderer/index.html'))
  await expect.poll(() => find() !== undefined).toBe(true)
  return find()!
}
const popups = (app: ElectronApplication) =>
  app.windows().filter((each) => each.url() === 'about:blank')
/** A press of the bar's button as the system sends it: it takes the keyboard from the page first. */
const pressBar = async (app: ElectronApplication, window: Page, name: string) => {
  const box = (await window.getByRole('menubar').getByRole('menuitem', { name }).boundingBox())!
  await app.evaluate(
    ({ BrowserWindow }, at) => {
      const { webContents } = BrowserWindow.getAllWindows()[0]!
      webContents.focus()
      const click = { button: 'left', clickCount: 1, ...at } as const
      webContents.sendInputEvent({ type: 'mouseDown', ...click })
      webContents.sendInputEvent({ type: 'mouseUp', ...click })
    },
    { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) },
  )
}
const openMenu = async (app: ElectronApplication, window: Page, name: string) => {
  await pressBar(app, window, name)
  await expect.poll(() => popups(app).length).toBe(1)
  const menu = popups(app)[0]!.getByRole('menu', { name })
  await expect(menu).toBeVisible()
  return menu
}
/** Clicks an item. The menu's view closes on the click, so a plain `click()` may lose its answer. */
const pick = (item: Locator) =>
  item.evaluate((button: HTMLElement) => void setTimeout(() => button.click()))
/** Where the page view is, and what the keyboard goes to. */
const pageView = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children
    return {
      box: view!.getBounds(),
      focused: (view as Electron.WebContentsView).webContents.isFocused(),
    }
  })

test('the menu bar stays visible, opens over the page and acts where the user was', async () => {
  test.skip(process.platform === 'darwin', 'macOS has its own menu bar')
  const app = await electron.launch({
    args: [...args, `--user-data-dir=${newProfile()}`],
    env: { ...process.env, CLAUDE_CLI_PATH: join(tmpdir(), 'no-such-claude-cli') },
  })
  try {
    const window = await chromeUi(app)
    const bar = window.getByRole('menubar')
    await expect(bar.getByRole('menuitem')).toHaveText(['File', 'Edit', 'View', 'Window'])
    expect(await bar.boundingBox()).toMatchObject({ x: 0, y: 0, height: MENU_BAR })

    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    await prompt.fill(`${origin}/`)
    await prompt.press('Enter')
    await expect.poll(() => app.windows().some((each) => each.url() === `${origin}/`)).toBe(true)
    const page = app.windows().find((each) => each.url() === `${origin}/`)!
    await expect.poll(async () => (await pageView(app)).box.y).toBe(MENU_BAR)
    const { box } = await pageView(app)

    // Edit acts on the page when the user was there, which gets the keyboard back.
    await page.locator('#field').focus()
    await app.evaluate(({ BrowserWindow }) => {
      const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children
      ;(view as Electron.WebContentsView).webContents.focus()
    })
    await expect.poll(async () => (await pageView(app)).focused).toBe(true)
    const selected = () =>
      page
        .locator('#field')
        .evaluate((field: HTMLInputElement) => field.selectionEnd! - field.selectionStart!)
    expect(await selected()).toBe(0)
    const edit = await openMenu(app, window, 'Edit')
    // Over the page, which stays where it is.
    expect((await pageView(app)).box).toEqual(box)
    await pick(edit.getByRole('menuitem', { name: 'Select All' }))
    await expect.poll(selected).toBe('page text'.length)
    await expect.poll(() => popups(app).length).toBe(0)
    await expect.poll(async () => (await pageView(app)).focused).toBe(true)

    // Escape closes a menu and gives the page the keyboard back; the bar is still there.
    await openMenu(app, window, 'File')
    await popups(app)[0]!.keyboard.down('Escape')
    await expect.poll(() => popups(app).length).toBe(0)
    await expect.poll(async () => (await pageView(app)).focused).toBe(true)
    await expect(bar).toBeVisible()

    // A menu item that asks for the prompt gets it.
    const file = await openMenu(app, window, 'File')
    await pick(file.getByRole('menuitem', { name: /^Prompt…/ }))
    await expect(prompt).toBeFocused()

    // Under the overview of all stacks it stays visible too.
    await app.evaluate(({ BrowserWindow }) => {
      const { webContents } = BrowserWindow.getAllWindows()[0]!
      webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab', modifiers: ['control'] })
    })
    const overview = window.locator('.stack-overview')
    await expect(overview).toBeVisible()
    expect((await overview.boundingBox())!.y).toBe(MENU_BAR)
  } finally {
    await app.close()
  }
})
