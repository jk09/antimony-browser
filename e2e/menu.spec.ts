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
import { RIBBON, newProfile } from './profile'

const args = ['.', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])]
let server: Server
let origin: string
let served = 0

test.beforeAll(async () => {
  server = createServer((request, response) => {
    if (request.url === '/two') served++
    response.setHeader('content-type', 'text/html')
    response.end(
      '<!doctype html><title>Form</title><input id="field" value="page text" autofocus>' +
        '<p><a id="next" href="/two">Next</a></p>' +
        (request.url === '/sound'
          ? '<script>const c = new AudioContext(), o = c.createOscillator(); o.connect(c.destination); o.start()</script>'
          : ''),
    )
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
/** A press of a ribbon button as the system sends it: it takes the keyboard from the page first. */
const press = async (app: ElectronApplication, window: Page, name: string) => {
  const box = (await window
    .getByRole('toolbar')
    .getByRole('button', { name, exact: true })
    .boundingBox())!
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
  await press(app, window, name)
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

test('the ribbon stays visible, its folders open over the page and act where the user was', async () => {
  test.skip(process.platform === 'darwin', 'macOS has its own menu bar')
  const app = await electron.launch({
    args: [...args, `--user-data-dir=${newProfile()}`],
    env: { ...process.env, CLAUDE_CLI_PATH: join(tmpdir(), 'no-such-claude-cli') },
  })
  try {
    const window = await chromeUi(app)
    const bar = window.getByRole('toolbar', { name: 'Ribbon' })
    await expect(bar.locator('.ribbon-folder')).toHaveText([
      'Tabs',
      'Page',
      'Edit',
      'Assistant',
      'View',
      'More',
    ])
    expect(await bar.boundingBox()).toMatchObject({ x: 0, y: 0, height: RIBBON })

    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    await prompt.fill(`${origin}/`)
    await prompt.press('Enter')
    await expect.poll(() => app.windows().some((each) => each.url() === `${origin}/`)).toBe(true)
    const page = app.windows().find((each) => each.url() === `${origin}/`)!
    await expect.poll(async () => (await pageView(app)).box.y).toBe(RIBBON)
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

    // Escape closes a folder and gives the page the keyboard back; the ribbon is still there.
    await openMenu(app, window, 'Page')
    await popups(app)[0]!.keyboard.down('Escape')
    await expect.poll(() => popups(app).length).toBe(0)
    await expect.poll(async () => (await pageView(app)).focused).toBe(true)
    await expect(bar).toBeVisible()

    // A menu item that asks for the prompt gets it.
    const assistant = await openMenu(app, window, 'Assistant')
    await pick(assistant.getByRole('menuitem', { name: /^Assistant Prompt/ }))
    await expect(prompt).toBeFocused()

    // Under the overview of all stacks it stays visible too.
    await app.evaluate(({ BrowserWindow }) => {
      const { webContents } = BrowserWindow.getAllWindows()[0]!
      webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab', modifiers: ['control'] })
    })
    const overview = window.locator('.stack-overview')
    await expect(overview).toBeVisible()
    expect((await overview.boundingBox())!.y).toBe(RIBBON)
  } finally {
    await app.close()
  }
})

test('the ribbon’s icons move, reload, zoom and simplify the page, which keeps the keyboard', async () => {
  const app = await electron.launch({
    args: [...args, `--user-data-dir=${newProfile({ home: `${origin}/one` })}`],
    env: { ...process.env, CLAUDE_CLI_PATH: join(tmpdir(), 'no-such-claude-cli') },
  })
  try {
    const window = await chromeUi(app)
    const icon = (name: string | RegExp) =>
      window.getByRole('toolbar', { name: 'Ribbon' }).getByRole('button', { name })
    const page = () =>
      app.evaluate(({ BrowserWindow }) => {
        const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children
        const { webContents } = view as Electron.WebContentsView
        return {
          path: new URL(webContents.getURL()).pathname,
          zoom: webContents.getZoomFactor(),
          focused: webContents.isFocused(),
        }
      })
    await expect(icon('Reload page')).toHaveAttribute('aria-disabled', 'false')
    await expect(icon('Back')).toHaveAttribute('aria-disabled', 'true')

    // Back and forward, once there is somewhere to go.
    const web = app.windows().find((each) => each.url().startsWith(origin))!
    await web.locator('#next').click()
    await expect.poll(async () => (await page()).path).toBe('/two')
    await expect(icon('Back')).toHaveAttribute('aria-disabled', 'false')
    await app.evaluate(({ BrowserWindow }) => {
      const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children
      ;(view as Electron.WebContentsView).webContents.focus()
    })
    await expect.poll(async () => (await page()).focused).toBe(true)
    await press(app, window, 'Back')
    await expect.poll(page).toMatchObject({ path: '/one', focused: true })
    await expect(icon('Forward')).toHaveAttribute('aria-disabled', 'false')
    await press(app, window, 'Forward')
    await expect.poll(page).toMatchObject({ path: '/two', focused: true })

    const before = served
    await expect(icon('Reload page')).toBeVisible()
    await press(app, window, 'Reload page')
    await expect.poll(() => served).toBe(before + 1)

    // The page alone is zoomed, not the browser around it.
    await press(app, window, 'Zoom page in')
    await expect(icon(/^Page zoom/)).toHaveText('110%')
    expect((await page()).zoom).toBeCloseTo(1.1)
    expect(
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.webContents.getZoomFactor(),
      ),
    ).toBe(1)
    await press(app, window, 'Page zoom 110%, reset to 100%')
    await expect(icon(/^Page zoom/)).toHaveText('100%')

    await expect(icon('Viewer mode')).toHaveAttribute('aria-pressed', 'false')
    await press(app, window, 'Viewer mode')
    await expect(icon('Viewer mode')).toHaveAttribute('aria-pressed', 'true')
    await expect(window.getByRole('region', { name: 'Viewer settings' })).toBeVisible()

    // Over the overview there is no page to act on.
    await press(app, window, 'All tabs')
    await expect(window.locator('.stack-overview')).toBeVisible()
    await expect(icon('Reload page')).toHaveAttribute('aria-disabled', 'true')
    await press(app, window, 'New tab')
    await expect(window.locator('.stack-overview')).toBeHidden()
  } finally {
    await app.close()
  }
})

test('the speaker mutes every page and its list single ones, also from a tab’s own window', async () => {
  const app = await electron.launch({
    args: [
      ...args,
      '--autoplay-policy=no-user-gesture-required',
      `--user-data-dir=${newProfile({ home: `${origin}/one` })}`,
    ],
    env: { ...process.env, CLAUDE_CLI_PATH: join(tmpdir(), 'no-such-claude-cli') },
  })
  try {
    const window = await chromeUi(app)
    const muted = () =>
      app.evaluate(
        ({ webContents }, from) =>
          webContents
            .getAllWebContents()
            .filter((each) => each.getURL().startsWith(from))
            .map((each) => [new URL(each.getURL()).pathname, each.isAudioMuted()])
            .sort(),
        origin,
      )
    const mutedPages = async () => (await muted()).filter(([, is]) => is).map(([path]) => path)
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    await prompt.fill(`${origin}/sound`)
    await prompt.press('Enter')
    await expect(window.locator('.ribbon [name="back"]')).toHaveAttribute('aria-disabled', 'false')
    await press(app, window, 'New tab')
    const speaker = window.locator('.ribbon [name="mute"]')
    const list = await openMenu(app, window, 'Mute single pages')
    const rows = list.getByRole('menuitemcheckbox')
    // Only the page that plays.
    await expect(rows).toHaveCount(1)
    await expect(rows).toHaveAccessibleName(/, playing$/)
    await expect(speaker).toHaveClass(/active/)

    await press(app, window, 'Mute all pages')
    await expect(speaker).toHaveAttribute('aria-pressed', 'true')
    // The home page under /sound is still loaded, besides the one in the new tab.
    expect(await mutedPages()).toEqual(['/one', '/one', '/sound'])
    await expect.poll(() => popups(app).length).toBe(0)

    // The list stays open, and the speaker follows.
    await openMenu(app, window, 'Mute single pages')
    const second = popups(app)[0]!.getByRole('menuitemcheckbox')
    await expect(second).toHaveAttribute('aria-checked', 'true')
    await second.click()
    await expect(second).toHaveAttribute('aria-checked', 'false')
    await expect(speaker).toHaveAttribute('aria-pressed', 'false')
    expect(await mutedPages()).toEqual(['/one'])
    await press(app, window, 'Mute single pages')
    await expect.poll(() => popups(app).length).toBe(0)

    // A tab's own window reaches all pages too.
    await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()!.getMenuItemById('stacks-window')!.click(),
    )
    const uis = () => app.windows().filter((each) => each.url().includes('/renderer/index.html'))
    await expect.poll(() => uis().length).toBe(2)
    const own = uis().find((each) => each !== window)!
    await own.getByRole('button', { name: 'Mute all pages' }).click()
    await expect(speaker).toHaveAttribute('aria-pressed', 'true')
    // The home page under /sound is still loaded, besides the one in the new tab.
    expect(await mutedPages()).toEqual(['/one', '/one', '/sound'])
  } finally {
    await app.close()
  }
})

test('every button of the ribbon fits the narrowest window', async () => {
  const app = await electron.launch({
    args: [...args, `--user-data-dir=${newProfile()}`],
    env: { ...process.env, CLAUDE_CLI_PATH: join(tmpdir(), 'no-such-claude-cli') },
  })
  try {
    const window = await chromeUi(app)
    // The button for a newer version too, with the longest thing it says (only Windows has an updater).
    const update = window.getByRole('button', { name: /^Update to Antimony/ })
    await expect(async () => {
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.webContents.send('update:state-changed', {
          kind: 'available',
          version: '0.20.0',
          failed: true,
        }),
      )
      await expect(update).toBeVisible({ timeout: 500 })
    }).toPass()
    for (const width of [1280, 1045, 1000, 865, 670, 620, 480]) {
      await app.evaluate(
        ({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]!.setContentSize(w, 500),
        width,
      )
      await expect.poll(() => window.evaluate(() => innerWidth)).toBe(width)
      const right = await window
        .locator('.ribbon button')
        .last()
        .evaluate((button) => button.getBoundingClientRect().right)
      expect(right).toBeLessThanOrEqual(width)
      expect(right).toBeGreaterThan(width - 12)
      const folders = await window.locator('.ribbon-folder').last().boundingBox()
      expect((await update.boundingBox())!.x).toBeGreaterThanOrEqual(folders!.x + folders!.width)
    }
  } finally {
    await app.close()
  }
})
