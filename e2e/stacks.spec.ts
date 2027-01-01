import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test'
import type { AntimonyApi } from '../src/shared/api'
import { RIBBON, newProfile } from './profile'

const args = ['.', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])]

// A → B → C by links, C′ from B, and a page that opens a new tab.
const pages: Record<string, string> = {
  '/a': '<!doctype html><title>Page A</title><a href="/b">to B</a>',
  '/b': '<!doctype html><title>Page B</title><a href="/c">to C</a> <a href="/c2">to C2</a>',
  '/c': '<!doctype html><title>Page C</title><a href="/other" target="_blank">new tab</a>',
  '/c2': '<!doctype html><title>Page C2</title>',
  '/v?v=1': '<!doctype html><title>Report 1</title><a href="/v?v=2">to 2</a>',
  '/v?v=2': '<!doctype html><title>Report 2</title><a href="/v?v=1">to 1</a>',
  '/other': '<!doctype html><title>Other root</title>',
  '/find?q=Two+words': '<!doctype html><title>Results</title><a href="/a">to A</a>',
}

const svg = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path fill="${color}" d="M0 0h8v8H0z"/></svg>`

let server: Server
let origin: string

test.beforeAll(async () => {
  server = createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html' })
    response.end(pages[request.url ?? ''] ?? '<!doctype html><title>Missing</title>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

const env = { ...process.env, CLAUDE_CLI_PATH: join(tmpdir(), 'no-such-claude-cli') }

/** Opens the overview of all stacks from the ribbon. */
const openOverview = async (window: Page) => {
  await window.getByRole('toolbar').getByRole('button', { name: 'All tabs' }).click()
  const overview = window.getByRole('dialog', { name: 'All tabs' })
  await expect(overview).toBeVisible()
  return overview
}

/** Whether the page view is drawn, and has the keyboard. */
const pageView = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children
    // No view while the tab has no page.
    const page = view as Electron.WebContentsView | undefined
    return {
      visible: page?.getVisible() ?? false,
      focused: page?.webContents.isFocused() ?? false,
    }
  })

/** The URL of the page view in the window (the active tab). */
const shownUrl = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children
    return (view as Electron.WebContentsView | undefined)?.webContents.getURL() ?? ''
  })

/** The browser window's chrome UI; after a restart `firstWindow` can be a restored page. */
const chromeWindow = async (app: ElectronApplication) => {
  const find = () =>
    app.windows().find((candidate) => /renderer\/index\.html$/.test(candidate.url()))
  await expect.poll(find).toBeTruthy()
  return find()!
}

const pageWindow = (app: ElectronApplication, path: string) =>
  expect
    .poll(() => app.windows().find((candidate) => candidate.url() === `${origin}${path}`))
    .toBeTruthy()
    .then(() => app.windows().find((candidate) => candidate.url() === `${origin}${path}`)!)

test('the header shows a branching stack, goes back by clicks and keeps stacks per tab', async () => {
  const profile = newProfile()
  const launch = () => electron.launch({ args: [...args, `--user-data-dir=${profile}`], env })
  let app = await launch()
  try {
    const window = await app.firstWindow()
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    const tree = window.getByRole('tree', { name: 'Visited pages' })
    const rows = () =>
      tree
        .getByRole('treeitem')
        .evaluateAll((items) =>
          items.map(
            (item) =>
              `${item.getAttribute('aria-level')}:${item.querySelector('.stack-row-title')!.textContent}${item.getAttribute('aria-current') ? '*' : ''}`,
          ),
        )

    await expect(prompt).toBeVisible()
    await prompt.fill(`${origin}/a`)
    await prompt.press('Enter')
    await (await pageWindow(app, '/a')).getByRole('link', { name: 'to B' }).click()
    await (await pageWindow(app, '/b')).getByRole('link', { name: 'to C', exact: true }).click()
    await expect.poll(rows).toEqual(['1:Page A', '2:Page B', '3:Page C*'])
    await expect(window.getByRole('button', { name: /^page-a/ })).toBeVisible()

    // Clicking A goes back; every row stays, only A is highlighted.
    await tree.getByText('Page A').click()
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/a`)
    await expect.poll(rows).toEqual(['1:Page A*', '2:Page B', '3:Page C'])

    // From B, another link branches: C and C′ are both children of B.
    await tree.getByText('Page B').click()
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/b`)
    await (await pageWindow(app, '/b')).getByRole('link', { name: 'to C2' }).click()
    await expect.poll(rows).toEqual(['1:Page A', '2:Page B', '3:Page C', '3:Page C2*'])

    // Ctrl+E goes to the page on screen in the tree, ← → Home End along its branch, Ctrl+E from
    // another page back to it, and Enter opens the page chosen.
    const focused = tree.locator('.stack-row:focus .stack-row-title')
    await pressCtrl(app, 'E', 'page')
    await expect(focused).toHaveText('Page C2')
    for (const [key, title] of [
      ['ArrowLeft', 'Page B'],
      ['Home', 'Page A'],
      ['ArrowRight', 'Page B'],
      ['End', 'Page C2'],
      ['ArrowUp', 'Page C'],
      ['ArrowLeft', 'Page B'],
    ] as const) {
      await window.keyboard.press(key)
      await expect(focused).toHaveText(title)
    }
    await pressCtrl(app, 'E', 'ui')
    await expect(focused).toHaveText('Page C2')
    await window.keyboard.press('ArrowLeft')
    await window.keyboard.press('Enter')
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/b`)
    await expect.poll(rows).toEqual(['1:Page A', '2:Page B*', '3:Page C', '3:Page C2'])

    // A new-tab link starts a new stack; @name switches back to the first one.
    await tree.getByText('Page C', { exact: true }).click()
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/c`)
    await (await pageWindow(app, '/c')).getByRole('link', { name: 'new tab' }).click()
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/other`)
    await expect.poll(rows).toEqual(['1:Other root*'])
    await prompt.fill('@page-a')
    await prompt.press('Enter')
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/c`)
    await expect.poll(rows).toEqual(['1:Page A', '2:Page B', '3:Page C*', '3:Page C2'])
    await app.close()

    // After a restart the current stack comes back at its active page.
    app = await launch()
    // The restored page's view can be created before the chrome UI: pick the UI by its URL.
    const restarted = app
    await expect
      .poll(() => restarted.windows().some((candidate) => !candidate.url().startsWith(origin)))
      .toBe(true)
    const again = restarted.windows().find((candidate) => !candidate.url().startsWith(origin))!
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/c`)
    await expect(again.getByTestId('page-info')).toContainText('Page C')
    // The overview lists all stacks; a click on one switches to it and shows its pages.
    const stacks = await openOverview(again)
    await expect(stacks.locator('.overview-card.current')).toContainText('page-a')
    // A stack's colour and icon change from its badge.
    await stacks.getByRole('button', { name: 'Colour and icon of page-a' }).click()
    const picker = again.getByRole('dialog', { name: 'Colour and icon of page-a' })
    await picker.getByTitle('pink').click()
    await picker.getByTitle('anchor').click()
    await expect(
      stacks
        .locator('.overview-card.current .stack-badge[data-color="pink"][data-icon="anchor"]')
        .first(),
    ).toBeVisible()
    await again.keyboard.press('Escape')
    await expect(picker).toBeHidden()
    await stacks.getByRole('button', { name: /^other-root/ }).click()
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/other`)
    await expect(again.getByRole('treeitem')).toHaveText([/Other root/])
  } finally {
    await app.close()
  }
})

test('a tab shows the icon of its root page, or its letter, also after a restart', async () => {
  // An .ico with one opaque blue pixel, which is where a page that names no icon has one.
  const ico = Buffer.from(
    '00000100010001010000010020003000000016000000' +
      '28000000010000000200000001002000000000000400000000000000000000000000000000000000' +
      'ff0000ff00000000',
    'hex',
  )
  const site = createServer((request, response) => {
    const { url } = request
    // A strict policy that allows its icon, but no `data:` images.
    const policy = "default-src 'none'; img-src 'self'"
    const html = { 'content-type': 'text/html', 'content-security-policy': policy }
    if (url === '/svg') {
      response.writeHead(200, html)
      response.end(
        `<!doctype html><title>Vector</title><link rel="icon" href="/red"><a href="${origin}/a">out</a>`,
      )
    } else if (url === '/red') {
      response.writeHead(200, { 'content-type': 'image/svg+xml' })
      response.end(svg('red'))
    } else if (url === '/favicon.ico') {
      response.writeHead(200, { 'content-type': 'text/plain' })
      response.end(ico)
    } else {
      response.writeHead(200, html)
      response.end('<!doctype html><title>Plain</title>')
    }
  })
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(site.address() as AddressInfo).port}`
  const profile = newProfile()
  const launch = () => electron.launch({ args: [...args, `--user-data-dir=${profile}`], env })
  let app = await launch()
  try {
    let window = await chromeWindow(app)
    const badge = () => window.locator('.stack-switcher .stack-badge')
    /** The colour in the middle of the icon. */
    const middle = () =>
      badge()
        .locator('img')
        .evaluate((image: HTMLImageElement) => {
          const canvas = document.createElement('canvas')
          const context = canvas.getContext('2d')!
          context.drawImage(image, 0, 0)
          return [...context.getImageData(16, 16, 1, 1).data].join()
        })
    const go = async (url: string) => {
      await window.locator('.prompt-input').fill(url)
      await window.locator('.prompt-input').press('Enter')
      await expect.poll(() => shownUrl(app)).toBe(url)
    }
    await go(`${base}/plain`)
    await expect(badge()).toHaveAttribute('data-icon', 'site')
    expect(await middle()).toBe('0,0,255,255')
    // A site whose icon is a web page has none.
    await go(`${origin}/a`)
    await expect(badge()).toHaveAttribute('data-icon', 'letter')
    await expect(badge()).toHaveAttribute('data-letter', '1')
    await go(`${base}/svg`)
    await expect.poll(middle).toBe('255,0,0,255')
    // Following a link out of the site keeps the icon of the tab's first page.
    const page = app.windows().find((candidate) => candidate.url() === `${base}/svg`)!
    await page.getByRole('link', { name: 'out' }).click()
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/a`)
    await expect.poll(middle).toBe('255,0,0,255')
    await app.close()

    app = await launch()
    window = await chromeWindow(app)
    await expect.poll(middle).toBe('255,0,0,255')
  } finally {
    await app.close()
    await new Promise<void>((resolve) => site.close(() => resolve()))
  }
})

test('the breadcrumbs over the page do what the tab list does, and stay after a restart', async () => {
  const profile = newProfile()
  const launch = () => electron.launch({ args: [...args, `--user-data-dir=${profile}`], env })
  let app = await launch()
  /** The page view's box in the window. */
  const pageBox = () =>
    app.evaluate(({ BrowserWindow }) => {
      const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children
      return (view as Electron.WebContentsView).getBounds()
    })
  try {
    const window = await app.firstWindow()
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    const trail = window.getByRole('tree', { name: 'Visited pages' })
    const crumbs = () =>
      trail
        .getByRole('treeitem')
        .evaluateAll((items) =>
          items.map(
            (item) =>
              item.querySelector('.stack-row-title')!.textContent +
              (item.getAttribute('aria-current') ? '*' : ''),
          ),
        )
    await prompt.fill(`${origin}/a`)
    await prompt.press('Enter')
    await (await pageWindow(app, '/a')).getByRole('link', { name: 'to B' }).click()
    await (await pageWindow(app, '/b')).getByRole('link', { name: 'to C', exact: true }).click()
    await expect.poll(crumbs).toEqual(['Page A', 'Page B', 'Page C*'])
    const beside = await pageBox()
    expect(beside.x).toBeGreaterThan(200)

    await window.getByRole('button', { name: 'Search page history' }).click()
    const listed = (await window
      .getByRole('dialog', { name: 'Search page history' })
      .boundingBox())!
    await window.keyboard.press('Escape')

    // The row takes the panel's place: the page gets its width and starts under the row.
    await window.getByRole('button', { name: 'Show pages as breadcrumbs' }).click()
    await expect.poll(async () => (await pageBox()).x).toBe(0)
    const under = await pageBox()
    expect(under.y).toBeGreaterThan(RIBBON + 20)
    expect(under.y).toBeLessThan(RIBBON + 60)
    expect(under.width).toBeGreaterThan(beside.width)

    // Back to B, whose other link starts a branch; the first one is in the list under the row.
    await trail.getByText('Page B').click()
    await expect.poll(crumbs).toEqual(['Page A', 'Page B*', 'Page C'])
    await (await pageWindow(app, '/b')).getByRole('link', { name: 'to C2' }).click()
    await expect.poll(crumbs).toEqual(['Page A', 'Page B', 'Page C2*'])
    await window.getByRole('button', { name: '1 more page opened from Page B' }).click()
    const branches = window.getByRole('tree', { name: 'Other branches' })
    await expect(branches.getByRole('treeitem')).toHaveText([/Page B/, /Page C/])
    // The list is over the page, not under its view.
    await expect.poll(async () => (await pageBox()).y).toBeGreaterThan(under.y + 30)
    const list = (await branches.boundingBox())!
    expect(list.y + list.height).toBeLessThanOrEqual((await pageBox()).y)
    await branches.getByText('Page C').click()
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/c`)
    await expect(branches).toBeHidden()
    await expect.poll(crumbs).toEqual(['Page A', 'Page B', 'Page C*'])

    // The keys, from the page: Ctrl+E, ← to B, ↓ into its branches, Enter.
    await pressCtrl(app, 'E', 'page')
    await window.keyboard.press('ArrowLeft')
    await window.keyboard.press('ArrowDown')
    await expect(branches.locator('.stack-row:focus')).toContainText('Page C2')
    await window.keyboard.press('Enter')
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/c2`)
    // The row takes this branch once it has drawn its page, which can be after the page shows.
    await expect.poll(crumbs).toEqual(['Page A', 'Page B', 'Page C2*'])

    // All crumbs are equally wide.
    const widths = () =>
      trail.locator('.crumb').evaluateAll((items) => items.map((item) => item.clientWidth))
    await expect.poll(async () => new Set(await widths()).size).toBe(1)

    // Alt+← and Alt+→ in the page go along the row; the page keeps the keyboard, and the Alt key
    // doesn't bring up the menu bar, whichever key goes up first.
    if (process.platform !== 'darwin') {
      const pressAlt = (keyCode: 'Left' | 'Right', altUpFirst: boolean) =>
        app.evaluate(
          ({ BrowserWindow }, { keyCode, altUpFirst }) => {
            const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children
            const { webContents } = view as Electron.WebContentsView
            webContents.focus()
            webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Alt', modifiers: ['alt'] })
            webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers: ['alt'] })
            const up = [
              { type: 'keyUp', keyCode },
              { type: 'keyUp', keyCode: 'Alt' },
            ] as const
            for (const event of altUpFirst ? [...up].reverse() : up) {
              webContents.sendInputEvent(event)
            }
          },
          { keyCode, altUpFirst },
        )
      const menuBar = () =>
        app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isMenuBarVisible())
      await pressAlt('Left', false)
      await expect.poll(() => shownUrl(app)).toBe(`${origin}/b`)
      expect(await menuBar()).toBe(false)
      expect((await pageView(app)).focused).toBe(true)
      await pressAlt('Left', true)
      await expect.poll(() => shownUrl(app)).toBe(`${origin}/a`)
      expect(await menuBar()).toBe(false)
      await expect.poll(crumbs).toEqual(['Page A*', 'Page B', 'Page C2'])
      await pressAlt('Right', false)
      await expect.poll(() => shownUrl(app)).toBe(`${origin}/b`)
      await expect.poll(crumbs).toEqual(['Page A', 'Page B*', 'Page C2'])
    }

    // Ctrl+Shift+F in the page opens the search over the page, which stays where it is: a view of
    // its own, on top, as wide as the popup in the list. Escape goes back to the page.
    const overlays = () => app.windows().filter((each) => each.url() === 'about:blank')
    const openedOverlay = async () => {
      await expect.poll(() => overlays().length).toBe(1)
      return overlays()[0]!
    }
    const topView = () =>
      app.evaluate(({ BrowserWindow }) => {
        const view = BrowserWindow.getAllWindows()[0]!.contentView.children.at(-1)
        const { webContents } = view as Electron.WebContentsView
        const focused = webContents.isFocused()
        return { url: webContents.getURL(), focused, box: view!.getBounds() }
      })
    // Playwright keeps the chrome UI believing it has the focus, so a row used before with the keys
    // would keep the hint row, which moves the page, though the page has the keyboard.
    await window.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await expect.poll(pageBox).toEqual(under)
    await pressCtrl(app, 'F', 'page', 'shift')
    const overlay = await openedOverlay()
    const box = overlay.getByRole('combobox')
    await expect(box).toBeFocused()
    await expect.poll(async () => (await topView()).focused).toBe(true)
    const small = (await topView()).box
    await overlay.keyboard.type('page')
    await expect(overlay.getByRole('option')).toHaveCount(4)
    await expect.poll(async () => (await topView()).box.height).toBeGreaterThan(small.height + 60)
    expect(await topView()).toMatchObject({ url: 'about:blank', focused: true })
    expect(small.y).toBeGreaterThan(RIBBON + 20)
    expect(small.y).toBeLessThan(under.y + 6)
    await expect.poll(pageBox).toEqual(under)
    expect((await overlay.getByRole('dialog').boundingBox())!.width).toBe(listed.width)
    expect(await overlay.evaluate(() => 'antimony' in globalThis)).toBe(false)
    // Asked for again it selects its text.
    await app.evaluate(({ BrowserWindow }) => {
      const view = BrowserWindow.getAllWindows()[0]!.contentView.children.at(-1)
      const { webContents } = view as Electron.WebContentsView
      const modifiers = [process.platform === 'darwin' ? 'cmd' : 'ctrl', 'shift'] as const
      webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F', modifiers: [...modifiers] })
    })
    const selection = () =>
      box.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])
    await expect.poll(selection).toEqual([0, 4])
    // The view closes on the way down of the key.
    await overlay.keyboard.down('Escape')
    await expect.poll(() => overlays().length).toBe(0)
    await expect.poll(async () => (await pageView(app)).focused).toBe(true)
    // The button closes it too; so does the page when it takes the keyboard.
    const glass = window.getByRole('button', { name: 'Search page history' })
    const openFromGlass = async () => {
      await glass.click()
      const opened = await openedOverlay()
      await expect(opened.getByRole('combobox')).toBeFocused()
      // Playwright keeps every page believing it has the focus, so it wouldn't hear of losing it.
      const devtools = await opened.context().newCDPSession(opened)
      await devtools.send('Emulation.setFocusEmulationEnabled', { enabled: false })
    }
    await openFromGlass()
    await glass.click()
    await expect.poll(() => overlays().length).toBe(0)
    await expect(glass).toHaveAttribute('aria-expanded', 'false')
    await openFromGlass()
    await app.evaluate(({ BrowserWindow }) => {
      const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children
      ;(view as Electron.WebContentsView).webContents.focus()
    })
    await expect.poll(() => overlays().length).toBe(0)
    await expect.poll(pageBox).toEqual(under)

    // Ctrl+Alt+W on B takes both branches; Undo brings them back.
    await trail.getByText('Page B').click()
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/b`)
    await expect.poll(crumbs).toEqual(['Page A', 'Page B*', 'Page C2'])
    await pressCtrl(app, 'W', 'page', 'alt')
    await expect.poll(crumbs).toEqual(['Page A*'])
    await window.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(crumbs).toEqual(['Page A', 'Page B*', 'Page C2'])

    // Ctrl+B hides the row and shows it again.
    await pressCtrl(app, 'B', 'page')
    await expect.poll(async () => (await pageBox()).y).toBe(RIBBON)
    await pressCtrl(app, 'B', 'page')
    await expect.poll(async () => (await pageBox()).y).toBeGreaterThan(RIBBON + 20)
    await app.close()

    app = await launch()
    const restarted = app
    const chrome = () =>
      restarted.windows().find((candidate) => !candidate.url().startsWith(origin))
    await expect.poll(() => chrome() !== undefined).toBe(true)
    await chrome()!.getByRole('button', { name: 'Show pages as a list' }).click()
    await expect.poll(async () => (await pageBox()).x).toBeGreaterThan(200)
    expect((await pageBox()).y).toBe(RIBBON)
  } finally {
    await app.close()
  }
})

test('an address typed in the prompt opens in a new stack; the one before keeps its pages', async () => {
  const app = await electron.launch({ args: [...args, `--user-data-dir=${newProfile()}`], env })
  try {
    const window = await app.firstWindow()
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    const items = window.getByRole('tree', { name: 'Visited pages' }).getByRole('treeitem')
    await prompt.fill(`${origin}/a`)
    await prompt.press('Enter')
    await (await pageWindow(app, '/a')).getByRole('link', { name: 'to B' }).click()
    await expect(items).toHaveText([/Page A/, /Page B/])

    await prompt.fill(`${origin}/other`)
    await prompt.press('Enter')
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/other`)
    await expect(items).toHaveText([/Other root/])
    await expect.poll(async () => (await pageView(app)).focused).toBe(true)

    await prompt.fill('@page-a')
    await prompt.press('Enter')
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/b`)
    await expect(items).toHaveText([/Page A/, /Page B/])
  } finally {
    await app.close()
  }
})

for (const layout of ['list', 'breadcrumbs'] as const) {
  test(`closing the last page of a stack removes it and shows another one (${layout})`, async () => {
    const app = await electron.launch({
      args: [...args, `--user-data-dir=${newProfile()}`],
      env,
    })
    try {
      const window = await app.firstWindow()
      const prompt = window.getByRole('textbox', { name: 'Prompt' })
      const pages = window
        .getByRole('tree', { name: 'Visited pages' })
        .getByRole('treeitem')
        .locator('.stack-row-title')
      const close = async (title: string) => {
        await pages.getByText(title, { exact: true }).hover()
        await window.getByRole('button', { name: `Close ${title}`, exact: true }).click()
      }
      await prompt.fill(`${origin}/c`)
      await prompt.press('Enter')
      await expect(pages).toHaveText(['Page C'])
      await prompt.fill(`${origin}/a`)
      await prompt.press('Enter')
      await (await pageWindow(app, '/a')).getByRole('link', { name: 'to B' }).click()
      await expect(pages).toHaveText(['Page A', 'Page B'])
      if (layout === 'breadcrumbs') {
        await window.getByRole('button', { name: 'Show pages as breadcrumbs' }).click()
      }

      // The page on screen stays when the one it was opened from closes.
      await close('Page A')
      await expect(pages).toHaveText(['Page B'])
      expect(await shownUrl(app)).toBe(`${origin}/b`)

      await close('Page B')
      await expect.poll(() => shownUrl(app)).toBe(`${origin}/c`)
      await expect(pages).toHaveText(['Page C'])
      await expect(window.locator('.stack-switcher')).toHaveText(/^page-c/)
      const overview = await openOverview(window)
      await expect(overview.locator('.overview-card')).toHaveCount(1)
    } finally {
      await app.close()
    }
  })
}

test('switching between two pages that link to each other adds no pages', async () => {
  const profile = newProfile()
  const app = await electron.launch({ args: [...args, `--user-data-dir=${profile}`], env })
  try {
    const window = await app.firstWindow()
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    const items = window.getByRole('tree', { name: 'Visited pages' }).getByRole('treeitem')
    await prompt.fill(`${origin}/v?v=1`)
    await prompt.press('Enter')
    for (const to of ['2', '1', '2', '1']) {
      const from = to === '2' ? '1' : '2'
      const page = await pageWindow(app, `/v?v=${from}`)
      await page.getByRole('link', { name: `to ${to}` }).click()
      await expect(items.and(window.locator('[aria-current]'))).toContainText(`Report ${to}`)
      await expect(items).toHaveText([/Report 1/, /Report 2/])
    }
  } finally {
    await app.close()
  }
})

/**
 * Presses Ctrl+`key` as real input in the page (or the chrome UI): Playwright's keyboard goes
 * through DevTools and skips `before-input-event`, where the shortcuts are caught.
 */
const pressCtrl = (
  app: ElectronApplication,
  keyCode: string,
  target: 'page' | 'ui',
  extra?: 'shift' | 'alt',
) =>
  app.evaluate(
    ({ BrowserWindow }, { keyCode, target, extra }) => {
      const modifiers: ('control' | 'shift' | 'alt')[] = extra ? ['control', extra] : ['control']
      const window = BrowserWindow.getAllWindows()[0]!
      const [view] = window.contentView.children
      const contents =
        target === 'page' ? (view as Electron.WebContentsView).webContents : window.webContents
      contents.focus()
      contents.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
      contents.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
    },
    { keyCode, target, extra },
  )

test('closes pages with ×, Ctrl+W and Ctrl+Alt+W and opens new stacks at the home page with Ctrl+T', async () => {
  const profile = newProfile()
  const app = await electron.launch({ args: [...args, `--user-data-dir=${profile}`], env })
  try {
    const window = await app.firstWindow()
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    const tree = window.getByRole('tree', { name: 'Visited pages' })
    const titles = () =>
      tree.locator('.stack-row-title').evaluateAll((items) => items.map((item) => item.textContent))

    await prompt.fill(`${origin}/a`)
    await prompt.press('Enter')
    await (await pageWindow(app, '/a')).getByRole('link', { name: 'to B' }).click()
    const b = await pageWindow(app, '/b')
    await b.getByRole('link', { name: 'to C', exact: true }).click()
    await expect.poll(titles).toEqual(['Page A', 'Page B', 'Page C'])

    // Ctrl+W in the page closes the active page; its parent is shown.
    await pageWindow(app, '/c')
    await pressCtrl(app, 'W', 'page')
    await expect.poll(titles).toEqual(['Page A', 'Page B'])
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/b`)

    // The × of a page above the one on screen closes it, and the page on screen stays.
    await b.getByRole('link', { name: 'to C', exact: true }).click()
    await expect.poll(titles).toEqual(['Page A', 'Page B', 'Page C'])
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/c`)
    const closeB = async () => {
      await tree.getByRole('treeitem').filter({ hasText: 'Page B' }).hover()
      await window.getByRole('button', { name: 'Close Page B' }).click()
    }
    await closeB()
    await expect.poll(titles).toEqual(['Page A', 'Page C'])
    expect(await shownUrl(app)).toBe(`${origin}/c`)

    // Ctrl+Alt+W closes the page on screen with everything below it: they go one after another,
    // the leaf first, and Undo brings them back with the page that was shown.
    await tree.getByText('Page A').click()
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/a`)
    await (await pageWindow(app, '/a')).getByRole('link', { name: 'to B' }).click()
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/b`)
    await (await pageWindow(app, '/b')).getByRole('link', { name: 'to C2' }).click()
    await expect.poll(titles).toEqual(['Page A', 'Page C', 'Page B', 'Page C2'])
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/c2`)
    await tree.getByText('Page B').click()
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/b`)
    await expect(tree.locator('[aria-current="page"]')).toContainText('Page B')
    await pressCtrl(app, 'W', 'page', 'alt')
    await expect(tree.locator('.stack-row.leaving')).toHaveCount(2)
    await expect.poll(titles).toEqual(['Page A', 'Page C'])
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/a`)
    await expect(window.getByText('and 1 page opened from it')).toBeVisible()
    await window.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(titles).toEqual(['Page A', 'Page C', 'Page B', 'Page C2'])
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/b`)
    await expect(window.getByRole('button', { name: 'Undo' })).toHaveCount(0)

    // Its × closes only the page itself, and the page opened from it moves up.
    await closeB()
    await expect.poll(titles).toEqual(['Page A', 'Page C', 'Page C2'])
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/a`)
    await expect(window.getByRole('button', { name: 'Undo' })).toHaveCount(0)

    // Ctrl+T opens a new stack at the home page.
    await prompt.fill(`/home ${origin}/c2`)
    await prompt.press('Enter')
    await pressCtrl(app, 'T', 'ui')
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/c2`)
    await expect.poll(titles).toEqual(['Page C2'])

    // Pressed in the page it does the same, and leaves the tab shown before as it was.
    await prompt.fill(`${origin}/a`)
    await prompt.press('Enter')
    await expect.poll(titles).toEqual(['Page C2', 'Page A'])
    await pressCtrl(app, 'T', 'page')
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/c2`)
    await expect.poll(titles).toEqual(['Page C2'])

    // A second later a spare tab waits at the home page: the next Ctrl+T shows it, focused.
    await window.waitForTimeout(1500)
    await pressCtrl(app, 'T', 'ui')
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/c2`)
    await expect.poll(titles).toEqual(['Page C2'])
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) => {
          const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children
          return (view as Electron.WebContentsView).webContents.isFocused()
        }),
      )
      .toBe(true)
  } finally {
    await app.close()
  }
})

test('a tab is called after the page its search led to; its name and icon are edited over the pages', async () => {
  const app = await electron.launch({ args: [...args, `--user-data-dir=${newProfile()}`], env })
  const windows = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)
  const popup = () => app.windows().find((candidate) => candidate.url() === 'about:blank')
  try {
    const window = await app.firstWindow()
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    const name = window.locator('.stack-switcher-name')
    await prompt.fill(`/home ${origin}/start`)
    await prompt.press('Enter')
    await pressCtrl(app, 'T', 'ui')
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/start`)
    await expect(name).toHaveText('New tab')
    const page = await pageWindow(app, '/start')
    await page.evaluate(() => void (location.href = '/find?q=Two+words'))
    await expect(name).toHaveText('two-words')
    await (await pageWindow(app, '/find?q=Two+words')).getByRole('link', { name: 'to A' }).click()
    await expect(name).toHaveText('page-a')

    // The editor lies over the page, with the keyboard in the name.
    await name.click()
    await expect.poll(() => popup() !== undefined).toBe(true)
    const editor = popup()!.getByRole('dialog', { name: 'Edit tab page-a' })
    await expect(editor.getByRole('textbox', { name: 'Name' })).toBeFocused()
    await editor.getByRole('radio', { name: 'cup' }).evaluate((radio: HTMLElement) => radio.click())
    await expect(window.locator('.stack-switcher .stack-badge')).toHaveAttribute('data-icon', 'cup')
    await editor.getByRole('textbox', { name: 'Name' }).fill('My films')
    // The view closes on Enter, so `press` may lose its answer.
    await editor
      .getByRole('textbox', { name: 'Name' })
      .press('Enter')
      .catch(() => {})
    await expect(name).toHaveText('my-films')
    await expect.poll(popup).toBeUndefined()

    // Ctrl+N opens a window with a new tab, which goes with it as it wasn't used.
    await pressCtrl(app, 'N', 'page')
    await expect.poll(windows).toBe(2)
    const own = () => app.windows().find((candidate) => candidate.url().includes('view=stack'))
    await expect.poll(() => own() !== undefined).toBe(true)
    await expect(own()!.locator('.stack-row-title')).toHaveText('Missing')
    await expect(name).toHaveText('my-films')
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((candidate) => candidate.webContents.getURL().includes('view=stack'))!
        .close(),
    )
    await expect.poll(windows).toBe(1)
    const tabs = (await openOverview(window)).locator('.overview-card')
    await expect(tabs.filter({ hasText: 'my-films' })).toHaveCount(1)
    await expect(tabs.filter({ hasText: 'New tab' })).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('Ctrl+Tab opens the overview, which stays until a stack is chosen or Escape is pressed', async () => {
  const app = await electron.launch({ args: [...args, `--user-data-dir=${newProfile()}`], env })
  try {
    const window = await app.firstWindow()
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    const overview = window.getByRole('dialog', { name: 'All tabs' })
    const selected = overview.locator('.overview-card.selected')

    // Two stacks: A → B → C, and the page C opens in a new tab.
    await prompt.fill(`${origin}/a`)
    await prompt.press('Enter')
    await (await pageWindow(app, '/a')).getByRole('link', { name: 'to B' }).click()
    await (await pageWindow(app, '/b')).getByRole('link', { name: 'to C', exact: true }).click()
    const pageC = await pageWindow(app, '/c')
    // Read (its words prepared) before it is left.
    await window.waitForTimeout(700)
    await pageC.getByRole('link', { name: 'new tab' }).click()
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/other`)

    /** Ctrl down, Tab, Ctrl up – as real input in the page or the chrome UI. */
    const ctrlTab = (target: 'page' | 'ui' = 'page') =>
      app.evaluate(({ BrowserWindow }, target) => {
        const window = BrowserWindow.getAllWindows()[0]!
        const [view] = window.contentView.children
        const contents =
          target === 'page' ? (view as Electron.WebContentsView).webContents : window.webContents
        contents.focus()
        contents.sendInputEvent({ type: 'keyDown', keyCode: 'Control', modifiers: ['control'] })
        contents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab', modifiers: ['control'] })
        contents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab', modifiers: ['control'] })
        contents.sendInputEvent({ type: 'keyUp', keyCode: 'Control' })
      }, target)

    // Open over everything, on the stack used before, after the keys are released.
    await ctrlTab()
    await expect(overview).toBeVisible()
    await expect(selected).toContainText('page-a')
    await expect.poll(async () => (await pageView(app)).visible).toBe(false)
    // The page shows through as a picture, right where it was.
    const behind = window.locator('.overview-behind')
    await expect(behind.locator('img')).toHaveAttribute('src', /^data:image\/jpeg/)
    expect(await behind.boundingBox()).toEqual(await window.locator('.page-area').boundingBox())
    await window.waitForTimeout(500)
    await expect(overview).toBeVisible()
    expect(await shownUrl(app)).toBe(`${origin}/other`)
    await window.keyboard.press('Enter')
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/c`)
    await expect(overview).toBeHidden()
    await expect.poll(() => pageView(app)).toEqual({ visible: true, focused: true })

    // Pressed twice around two stacks it is back at the current one; Escape changes nothing.
    await ctrlTab()
    await expect(selected).toContainText('other-root')
    await ctrlTab('ui')
    await expect(selected).toContainText('page-a')
    await window.keyboard.press('Escape')
    await expect(overview).toBeHidden()
    expect(await shownUrl(app)).toBe(`${origin}/c`)
    await expect.poll(async () => (await pageView(app)).visible).toBe(true)

    // Page C says "new tab" only in its text: part of a word finds its stack.
    await ctrlTab()
    await window.getByRole('button', { name: 'Open a new tab' }).waitFor()
    await window.keyboard.type('ew ta')
    await expect(overview.locator('.overview-card')).toHaveCount(1)
    await expect(overview.getByRole('button', { name: /^Page C/ })).toBeVisible()

    // Tab goes from stack to stack, not through the buttons on the cards.
    await window.keyboard.press('Control+A')
    await window.keyboard.press('Backspace')
    await expect(overview.locator('.overview-card')).toHaveCount(2)
    const before = await selected.locator('.overview-name').textContent()
    await window.keyboard.press('Tab')
    await expect(selected.locator('.overview-name')).not.toHaveText(before!)
    await window.keyboard.press('Tab')
    await expect(selected.locator('.overview-name')).toHaveText(before!)
    await expect(overview.getByRole('combobox')).toBeFocused()
    await window.keyboard.press('Escape')
  } finally {
    await app.close()
  }
})

test('a closed stack is found in the stack history with pictures and a summary, and restored', async () => {
  const app = await electron.launch({
    args: [...args, `--user-data-dir=${newProfile()}`],
    env: { ...env, CLAUDE_CLI_PATH: resolve(import.meta.dirname, 'fixtures/fake-claude.mjs') },
  })
  try {
    const window = await app.firstWindow()
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    await expect(prompt).toBeVisible()
    await prompt.fill(`${origin}/a`)
    await prompt.press('Enter')
    const pageA = await pageWindow(app, '/a')
    await pageA.waitForLoadState('load')
    // The thumbnail is taken 0.4 s after the page loaded.
    await window.waitForTimeout(900)
    await pageA.getByRole('link', { name: 'to B' }).click()
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/b`)
    await window.waitForTimeout(900)
    // Closing the current stack in the overview leaves it open, page hidden, with the keyboard.
    const overview = await openOverview(window)
    await overview.getByRole('button', { name: 'Close page-a' }).click()
    await expect.poll(() => shownUrl(app)).not.toBe(`${origin}/b`)
    expect((await pageView(app)).visible).toBe(false)
    await window.keyboard.press('Escape')
    await expect(overview).toBeHidden()

    // A page picked in the history brings its stack back, at that page.
    const tree = window.getByRole('tree', { name: 'Visited pages' })
    await prompt.fill('/history')
    await prompt.press('Enter')
    const visited = window.getByRole('list', { name: 'History results' })
    await visited.getByRole('button', { name: 'Page A', exact: true }).click()
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/a`)
    await expect(visited).toBeHidden()
    await expect(tree.getByRole('treeitem')).toHaveCount(2)
    // Its other page goes to that node, adding none.
    await prompt.fill('/history')
    await prompt.press('Enter')
    await visited.getByRole('button', { name: 'Page B', exact: true }).click()
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/b`)
    await expect(tree.getByRole('treeitem')).toHaveCount(2)
    await (await openOverview(window)).getByRole('button', { name: 'Close page-a' }).click()
    await expect.poll(() => shownUrl(app)).not.toBe(`${origin}/b`)
    await window.keyboard.press('Escape')
    await expect(overview).toBeHidden()

    // From the pages view of /history to its stacks view.
    await prompt.fill('/history')
    await prompt.press('Enter')
    await window
      .getByRole('group', { name: 'History view' })
      .getByRole('button', { name: 'Tabs' })
      .click()
    const view = window.getByRole('region', { name: 'Tab history' })
    const square = view.getByRole('button', { name: /^page-a.*2 pages · closed/ })
    await expect(square.locator('img')).toHaveCount(2)
    const box = (await square.boundingBox())!
    expect(Math.abs(box.width - box.height)).toBeLessThan(2)
    await expect(square).not.toContainText('Fake summary')
    await view.getByRole('button', { name: 'Write summaries' }).click()
    await expect(square).toContainText('Fake summary of page-a.')
    await square.click()
    const cards = view.getByRole('list', { name: 'Pages of page-a' })
    await expect(cards.getByRole('listitem')).toHaveCount(2)
    await expect(cards.locator('img')).toHaveCount(2)
    await view.getByRole('button', { name: 'Restore tab' }).click()
    await expect(view).toBeHidden()
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/b`)
    await expect(
      window.getByRole('tree', { name: 'Visited pages' }).getByRole('treeitem'),
    ).toHaveCount(2)
  } finally {
    await app.close()
  }
})

test('the browser’s own pages open in the System stack; a tab always shows its page', async () => {
  const app = await electron.launch({ args: [...args, `--user-data-dir=${newProfile()}`], env })
  try {
    const window = await app.firstWindow()
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    const tree = window.getByRole('tree', { name: 'Visited pages' })
    const history = window.getByRole('region', { name: 'History', exact: true })
    const skills = window.getByRole('region', { name: 'Skills', exact: true })
    const width = () =>
      app.evaluate(({ BrowserWindow }) => {
        const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children
        return (view as Electron.WebContentsView | undefined)?.getBounds().width ?? 0
      })
    const run = async (text: string) => {
      await prompt.fill(text)
      await prompt.press('Enter')
    }
    await expect(prompt).toBeVisible()
    await run(`${origin}/a`)
    await (await pageWindow(app, '/a')).getByRole('link', { name: 'to B' }).click()
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/b`)

    await run('/history')
    await expect(history).toBeVisible()
    await run('/skills')
    await expect(skills).toBeVisible()
    await expect(history).toBeHidden()
    await expect(tree.getByRole('treeitem')).toHaveText([/^History/, /^Skills/])
    await expect.poll(width).toBe(0)
    await skills.getByRole('searchbox').fill('back')

    // The rows and the search switch between its pages.
    await tree.getByText('History').click()
    await expect(history).toBeVisible()
    await window.getByRole('button', { name: 'Search page history' }).click()
    await window.getByRole('combobox', { name: 'Search page history in this tab' }).fill('skil')
    await window.keyboard.press('Enter')
    await expect(skills).toBeVisible()

    // The stack behind it: its page is shown, though it was its current one all along.
    await (await openOverview(window)).getByRole('button', { name: /^page-a/ }).click()
    await expect(skills).toBeHidden()
    await expect.poll(width).toBeGreaterThan(200)
    await tree.getByText('Page A').click()
    await expect.poll(() => shownUrl(app)).toBe(`${origin}/a`)

    // Back in the System stack everything is as it was left.
    await (await openOverview(window)).getByRole('button', { name: /^system/ }).click()
    await expect(skills.getByRole('searchbox')).toHaveValue('back')
    await expect(skills.getByRole('searchbox')).toBeFocused()

    // An address typed while it is shown, even the one behind it, shows the page.
    await run(`${origin}/a`)
    await expect(skills).toBeHidden()
    await expect.poll(width).toBeGreaterThan(200)

    // Closing the last page closes the stack and shows the web page.
    await (await openOverview(window)).getByRole('button', { name: /^system/ }).click()
    await skills.getByRole('searchbox').press('Escape')
    await expect(history).toBeVisible()
    await history.getByRole('searchbox').press('Escape')
    await expect(window.locator('.stack-switcher')).toHaveText(/^page-a/)
    await expect.poll(width).toBeGreaterThan(200)
  } finally {
    await app.close()
  }
})

test('a stack opens in a window of its own with its page, and comes back when it closes', async () => {
  const app = await electron.launch({ args: [...args, `--user-data-dir=${newProfile()}`], env })
  /** The page's URL and state in the browser window or the stack's own window. */
  const pageIn = (own: boolean) =>
    app.evaluate(({ BrowserWindow }, own) => {
      const window = BrowserWindow.getAllWindows().find(
        // One that is closing may still be listed.
        (candidate) =>
          !candidate.isDestroyed() &&
          !candidate.webContents.isDestroyed() &&
          candidate.webContents.getURL().includes('view=stack') === own,
      )
      const view = window?.contentView.children[0] as Electron.WebContentsView | undefined
      return view?.webContents.getURL() ?? null
    }, own)
  const ownWindow = () => app.windows().find((candidate) => candidate.url().includes('view=stack'))
  try {
    const window = await app.firstWindow()
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    const titles = (of: Page) =>
      of
        .getByRole('treeitem')
        .locator('.stack-row-title')
        .evaluateAll((items) => items.map((item) => item.textContent))
    await prompt.fill(`${origin}/a`)
    await prompt.press('Enter')
    await (await pageWindow(app, '/a')).getByRole('link', { name: 'to B' }).click()
    await (await pageWindow(app, '/b')).getByRole('link', { name: 'to C', exact: true }).click()
    const pageC = await pageWindow(app, '/c')
    await pageC.getByRole('link', { name: 'new tab' }).click()
    await expect.poll(() => pageIn(false)).toBe(`${origin}/other`)
    // A mark that a reload of the page would lose.
    await pageC.evaluate(() => (document.body.dataset['kept'] = 'yes'))

    // The other stack moves out from the overview, its page as it was; this one stays.
    const overview = await openOverview(window)
    await overview.getByRole('button', { name: /^page-a/ }).click({ modifiers: ['Shift'] })
    await expect.poll(() => pageIn(true)).toBe(`${origin}/c`)
    expect(await pageIn(false)).toBe(`${origin}/other`)
    await expect.poll(ownWindow).toBeTruthy()
    const own = ownWindow()!
    await expect.poll(() => titles(own)).toEqual(['Page A', 'Page B', 'Page C'])
    expect(await pageC.evaluate(() => document.body.dataset['kept'])).toBe('yes')
    // Both windows are named the same way, with the version.
    const nativeTitles = () =>
      app.evaluate(({ app, BrowserWindow }) =>
        BrowserWindow.getAllWindows()
          .map((candidate) => candidate.getTitle().replace(app.getVersion(), '<version>'))
          .sort(),
      )
    await expect
      .poll(nativeTitles)
      .toEqual([
        'Other root – other-root – Antimony <version>',
        'Page C – page-a – Antimony <version>',
      ])

    // Ctrl+W pressed in its page closes that page, not the browser window's.
    await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows().find((candidate) =>
        candidate.webContents.getURL().includes('view=stack'),
      )!
      const { webContents } = window.contentView.children[0] as Electron.WebContentsView
      webContents.sendInputEvent({ type: 'keyDown', keyCode: 'W', modifiers: ['control'] })
      webContents.sendInputEvent({ type: 'keyUp', keyCode: 'W', modifiers: ['control'] })
    })
    await expect.poll(() => titles(own)).toEqual(['Page A', 'Page B'])
    expect(await pageIn(false)).toBe(`${origin}/other`)

    // The page fills the window between the pages and the window's own assistant.
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) => {
          const window = BrowserWindow.getAllWindows().find((candidate) =>
            candidate.webContents.getURL().includes('view=stack'),
          )!
          const [width = 0, height = 0] = window.getContentSize()
          const box = window.contentView.children[0]!.getBounds()
          return [box.x > 200, box.y, width - box.x - box.width, box.y + box.height === height]
        }),
      )
      .toEqual([true, RIBBON, 400, true])

    // Going back in its tree and typing an address act there, not in the browser window; the
    // address gets a stack of its own.
    await own.getByRole('treeitem').filter({ hasText: 'Page A' }).click()
    await expect.poll(() => pageIn(true)).toBe(`${origin}/a`)
    await own.getByRole('textbox', { name: 'Prompt' }).fill(`${origin}/c2`)
    await own.keyboard.press('Enter')
    await expect.poll(() => pageIn(true)).toBe(`${origin}/c2`)
    await expect.poll(() => titles(own)).toEqual(['Page C2'])
    expect(await pageIn(false)).toBe(`${origin}/other`)

    // What is the browser window's is refused.
    const refused = await own.evaluate(() => {
      const { stacks, passwords, history } = (globalThis as unknown as { antimony: AntimonyApi })
        .antimony
      const search = { query: '', related: false, bookmarked: false }
      const asked: Promise<unknown>[] = [
        stacks.history(''),
        passwords.list(),
        history.search(search),
      ]
      return Promise.all(asked.map((answer) => answer.then(() => 'answered', String)))
    })
    for (const answer of refused) expect(answer).toContain('Rejected')

    // Closed, its stacks are among the others again, the page still loaded.
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((candidate) => candidate.webContents.getURL().includes('view=stack'))!
        .close(),
    )
    await expect.poll(() => ownWindow()).toBeUndefined()
    await prompt.fill('@page-a')
    await prompt.press('Enter')
    await expect.poll(() => pageIn(false)).toBe(`${origin}/a`)

    // The button moves the current stack out, and the one in the window brings it back.
    await window.getByRole('button', { name: 'Open in a new window' }).click()
    await expect.poll(() => pageIn(true)).toBe(`${origin}/a`)
    await expect.poll(() => pageIn(false)).toBe(`${origin}/c2`)
    await expect.poll(() => ownWindow()).toBeTruthy()
    await ownWindow()!.getByRole('button', { name: 'Move to the main window' }).click()
    await expect.poll(() => pageIn(false)).toBe(`${origin}/a`)
    await expect.poll(() => ownWindow()).toBeUndefined()
  } finally {
    await app.close()
  }
})

test('every window has a prompt and a conversation of its own, and the shortcuts act there', async () => {
  const app = await electron.launch({
    args: [...args, `--user-data-dir=${newProfile()}`],
    env: { ...env, CLAUDE_CLI_PATH: resolve(import.meta.dirname, 'fixtures/fake-claude.mjs') },
  })
  /** What a window shows: the browser window, or the stack's own. */
  const shown = (own: boolean) =>
    app.evaluate(({ BrowserWindow }, own) => {
      const window = BrowserWindow.getAllWindows().find(
        (candidate) => candidate.webContents.getURL().includes('view=stack') === own,
      )!
      const view = window.contentView.children[0] as Electron.WebContentsView
      return view.webContents.getURL()
    }, own)
  /** Ctrl+Alt+B pressed in a window's page. */
  const toggle = (own: boolean) =>
    app.evaluate(({ BrowserWindow }, own) => {
      const window = BrowserWindow.getAllWindows().find(
        (candidate) => candidate.webContents.getURL().includes('view=stack') === own,
      )!
      const { webContents } = window.contentView.children[0] as Electron.WebContentsView
      const modifiers: ('control' | 'alt')[] = ['control', 'alt']
      webContents.sendInputEvent({ type: 'keyDown', keyCode: 'B', modifiers })
      webContents.sendInputEvent({ type: 'keyUp', keyCode: 'B', modifiers })
    }, own)
  const parts = (window: Page) => ({
    panel: window.getByRole('complementary', { name: 'Assistant' }),
    prompt: window.getByRole('textbox', { name: 'Prompt' }),
    conversation: window.getByRole('region', { name: 'Conversation' }),
  })
  try {
    const window = await app.firstWindow()
    const main = parts(window)
    await main.prompt.fill(`${origin}/a`)
    await main.prompt.press('Enter')
    await (await pageWindow(app, '/a')).getByRole('link', { name: 'to B' }).click()
    await expect(window.getByRole('treeitem')).toHaveCount(2)
    await window.getByRole('button', { name: 'Open in a new window' }).click()
    const ownWindow = () =>
      app.windows().find((candidate) => candidate.url().includes('view=stack'))
    await expect.poll(ownWindow).toBeTruthy()
    const own = parts(ownWindow()!)
    await main.prompt.fill(`${origin}/other`)
    await main.prompt.press('Enter')
    await expect.poll(() => shown(false)).toBe(`${origin}/other`)

    // The panel of one window, not of the other.
    await toggle(true)
    await expect(own.panel).toBeHidden()
    await expect(main.panel).toBeVisible()
    await toggle(true)
    await expect(own.prompt).toBeFocused()
    await toggle(false)
    await expect(main.panel).toBeHidden()
    await expect(own.panel).toBeVisible()
    await toggle(false)
    await expect(main.panel).toBeVisible()

    // Each assistant works on its window's page, in its own conversation.
    await own.prompt.fill(`open ${origin}/c`)
    await own.prompt.press('Enter')
    await expect.poll(() => shown(true)).toBe(`${origin}/c`)
    expect(await shown(false)).toBe(`${origin}/other`)
    await expect(own.conversation).toContainText(`open ${origin}/c`)
    await main.prompt.fill('what is this?')
    await main.prompt.press('Enter')
    await expect(main.conversation).toContainText('CLI echo: what is this?')
    await expect(main.conversation).not.toContainText('open ')
    await expect(own.conversation).not.toContainText('what is this?')

    // Skills too; and one of the browser's own pages opens in the browser window.
    await own.prompt.fill('/bookmark read this later')
    await own.prompt.press('Enter')
    await expect(own.conversation).toContainText('Bookmarked this page.')
    await expect(main.conversation).not.toContainText('Bookmarked')
    await ownWindow()!.evaluate('window.antimony.navigation.back()')
    await expect.poll(() => shown(true)).toBe(`${origin}/b`)
    expect(await shown(false)).toBe(`${origin}/other`)
    await own.prompt.fill('/history')
    await own.prompt.press('Enter')
    await expect(window.getByRole('region', { name: 'History' })).toBeVisible()

    // Nothing of the prompt is cut off in a window a quarter of a screen wide.
    await app.evaluate(({ BrowserWindow }) => {
      for (const each of BrowserWindow.getAllWindows()) each.setContentSize(640, 540)
    })
    for (const each of [window, ownWindow()!]) {
      await expect.poll(() => each.evaluate(() => document.documentElement.clientWidth)).toBe(640)
      const fits = () =>
        each.evaluate(() => {
          const card = document.querySelector('.prompt-card')!
          const input = document.querySelector<HTMLElement>('.prompt-input')!
          const { right, bottom } = document.querySelector('.prompt-send')!.getBoundingClientRect()
          return {
            sideways: card.scrollWidth > card.clientWidth,
            hintCut: input.scrollHeight > input.clientHeight,
            scrollBar: input.clientWidth < input.offsetWidth,
            sendShown: right <= innerWidth && bottom <= innerHeight,
          }
        })
      await expect.poll(fits).toEqual({
        sideways: false,
        hintCut: false,
        scrollBar: false,
        sendShown: true,
      })
    }
  } finally {
    await app.close()
  }
})

test('a new window keeps to itself: Ctrl+Tab, links, Ctrl+T and closing act there', async () => {
  const app = await electron.launch({ args: [...args, `--user-data-dir=${newProfile()}`], env })
  /** The page shown in the browser window, or in the new one. */
  const shown = (own: boolean) =>
    app.evaluate(({ BrowserWindow }, own) => {
      const window = BrowserWindow.getAllWindows().find(
        (candidate) => candidate.webContents.getURL().includes('view=stack') === own,
      )
      const view = window?.contentView.children[0] as Electron.WebContentsView | undefined
      return view ? { url: view.webContents.getURL(), visible: view.getVisible() } : null
    }, own)
  /** Ctrl+`keyCode` pressed in the new window's page. */
  const press = (keyCode: string) =>
    app.evaluate(({ BrowserWindow }, keyCode) => {
      const window = BrowserWindow.getAllWindows().find((candidate) =>
        candidate.webContents.getURL().includes('view=stack'),
      )!
      const { webContents } = window.contentView.children[0] as Electron.WebContentsView
      webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers: ['control'] })
      webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers: ['control'] })
    }, keyCode)
  const at = (path: string, visible = true) => ({ url: `${origin}${path}`, visible })
  try {
    const window = await app.firstWindow()
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    await prompt.fill(`/home ${origin}/start`)
    await prompt.press('Enter')
    await prompt.fill(`${origin}/a`)
    await prompt.press('Enter')
    await expect.poll(() => shown(false)).toEqual(at('/a'))
    await pressCtrl(app, 'N', 'page')
    const ownWindow = () =>
      app.windows().find((candidate) => candidate.url().includes('view=stack'))
    await expect.poll(ownWindow).toBeTruthy()
    const own = ownWindow()!
    await own.getByRole('textbox', { name: 'Prompt' }).fill(`${origin}/c`)
    await own.keyboard.press('Enter')
    await expect.poll(() => shown(true)).toEqual(at('/c'))

    // A link that asks for a new tab opens it in this window.
    await (await pageWindow(app, '/c')).getByRole('link', { name: 'new tab' }).click()
    await expect.poll(() => shown(true)).toEqual(at('/other'))
    expect(await shown(false)).toEqual(at('/a'))

    // The overview covers this window only, and switches the tab in it.
    const overviewIn = (of: Page) => of.getByRole('dialog', { name: 'All tabs' })
    await press('Tab')
    await expect(overviewIn(own)).toBeVisible()
    await expect(overviewIn(window)).toBeHidden()
    await expect.poll(() => shown(true)).toEqual(at('/other', false))
    expect(await shown(false)).toEqual(at('/a'))
    await expect(overviewIn(own).locator('.overview-card.selected')).toContainText('page-c')
    await expect(
      overviewIn(own).locator('.overview-card').filter({ hasText: 'page-a' }),
    ).toContainText('In another window')
    await own.keyboard.press('Enter')
    await expect.poll(() => shown(true)).toEqual(at('/c'))
    await expect(overviewIn(own)).toBeHidden()

    // A new tab too; closed, the window goes back to the tab before.
    await press('T')
    await expect.poll(() => shown(true)).toEqual(at('/start'))
    await expect(own.getByRole('treeitem')).toHaveCount(1)
    await press('W')
    await expect.poll(() => shown(true)).toEqual(at('/c'))
    expect(await shown(false)).toEqual(at('/a'))
  } finally {
    await app.close()
  }
})

test('closing the browser window closes the stacks’ own windows and quits', async () => {
  const app = await electron.launch({ args: [...args, `--user-data-dir=${newProfile()}`], env })
  const window = await app.firstWindow()
  const prompt = window.getByRole('textbox', { name: 'Prompt' })
  await prompt.fill(`${origin}/a`)
  await prompt.press('Enter')
  await expect(window.getByRole('treeitem')).toHaveText([/Page A/])
  await window.getByRole('button', { name: 'Open in a new window' }).click()
  await expect
    .poll(() => app.windows().some((candidate) => candidate.url().includes('view=stack')))
    .toBe(true)
  const exited = new Promise((resolve) => app.process().once('exit', resolve))
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((candidate) => !candidate.webContents.getURL().includes('view=stack'))!
      .close(),
  )
  expect(await exited).toBe(0)
})

test('stacks are grouped in folders, shown by folder and opened side by side in windows', async () => {
  const profile = newProfile()
  const launch = () => electron.launch({ args: [...args, `--user-data-dir=${profile}`], env })
  let app = await launch()
  /** The windows of single stacks: what each shows, where it is and whether it is in use. */
  const own = () =>
    app.evaluate(({ BrowserWindow, screen }) => ({
      area: screen.getPrimaryDisplay().workArea,
      windows: BrowserWindow.getAllWindows()
        .filter((each) => each.webContents.getURL().includes('view=stack') && each.isVisible())
        .map((each) => ({
          url: (each.contentView.children[0] as Electron.WebContentsView).webContents.getURL(),
          box: each.getBounds(),
        }))
        .sort((a, b) => a.box.x - b.box.x),
    }))
  try {
    const window = await app.firstWindow()
    const prompt = window.getByRole('textbox', { name: 'Prompt' })
    for (const path of ['/a', '/b', '/other']) {
      await prompt.fill(`${origin}${path}`)
      await prompt.press('Enter')
      await expect.poll(() => shownUrl(app)).toBe(`${origin}${path}`)
    }

    await window.getByRole('button', { name: 'Show pages as breadcrumbs' }).click()

    // Two stacks marked in the flat view become a folder.
    let overview = await openOverview(window)
    const cards = () => overview.locator('.overview-card .overview-name')
    await expect(cards()).toHaveText(['other-root', 'page-b', 'page-a'])
    await overview.getByText('page-b', { exact: true }).click({ modifiers: ['Control'] })
    await overview.getByText('page-a', { exact: true }).click({ modifiers: ['Control'] })
    await overview.getByRole('button', { name: 'Group 2' }).click()
    const name = overview.getByRole('textbox', { name: 'New name for New folder' })
    await expect(name).toBeFocused()
    await name.fill('Reading')
    await name.press('Enter')
    await expect(cards()).toHaveText(['Reading', 'other-root'])

    // A second folder, dropped into the first, then taken out again over the path.
    await overview.getByRole('button', { name: 'New folder' }).click()
    await expect(name).toBeFocused()
    await name.fill('Later')
    await name.press('Enter')
    await expect(cards()).toHaveText(['Later', 'Reading', 'other-root'])
    const card = (text: string) => overview.locator('.overview-card', { hasText: text })
    await card('Later').dragTo(card('Reading'))
    await expect(cards()).toHaveText(['Reading', 'other-root'])
    await card('Reading').click()
    await expect(cards()).toHaveText(['Later', 'page-b', 'page-a'])
    await expect(overview.getByRole('button', { name: /side by side/ })).toHaveCount(0)
    await card('Later').dragTo(overview.getByRole('button', { name: 'All tabs' }))
    await expect(cards()).toHaveText(['page-b', 'page-a'])

    // Side by side over the whole screen, the first one with the keyboard.
    await overview.getByRole('button', { name: 'Open 2 tabs side by side' }).click()
    await expect.poll(async () => (await own()).windows.length).toBe(2)
    const { area, windows } = await own()
    expect(windows.map(({ url }) => url)).toEqual([`${origin}/b`, `${origin}/a`])
    const half = { y: area.y, width: area.width / 2, height: area.height }
    expect(windows.map(({ box }) => box)).toEqual([
      { x: area.x, ...half },
      { x: area.x + area.width / 2, ...half },
    ])
    // Too narrow for the list of pages, they still show the breadcrumbs, over the page.
    const owns = app.windows().filter((each) => each.url().includes('view=stack'))
    expect(owns).toHaveLength(2)
    for (const each of owns) {
      await expect(each.getByRole('tree', { name: 'Visited pages' })).toBeVisible()
    }
    await expect
      .poll(() =>
        app.evaluate(
          ({ BrowserWindow }, ribbon) =>
            BrowserWindow.getAllWindows()
              .filter((each) => each.webContents.getURL().includes('view=stack'))
              .map((each) => each.contentView.children[0]!.getBounds())
              .map(({ x, y }) => [x, y > ribbon + 20 && y < ribbon + 60]),
          RIBBON,
        ),
      )
      .toEqual([
        [0, true],
        [0, true],
      ])
    // The browser window kept its stack.
    const tab = (await chromeWindow(app)).locator('.stack-switcher-name')
    await expect(tab).toHaveText('other-root')

    // The folders and the view are there after a restart.
    await app.close()
    app = await launch()
    const again = await chromeWindow(app)
    overview = await openOverview(again)
    await expect(cards()).toHaveText(['Later', 'Reading', 'other-root'])
  } finally {
    await app.close()
  }
})
