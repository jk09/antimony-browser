import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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

// Chromium refuses to run as root with its sandbox on (e.g. in containers); CI runs as a normal user.
const args = ['.', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])]

let pages: Server
let origin: string
let model: Server
/** The model steps the fake Claude Code CLI asked for (FAKE_CLAUDE_MODEL_URL). */
let requests: {
  body: {
    model: string
    hasApiKey: boolean
    messages: { content: Block[] }[]
    tools: { name: string }[]
  }
}[]

type Block = { type: string; [key: string]: unknown }
/** The fake model: the content of its next reply, given the conversation so far. */
type Script = (messages: { content: Block[] }[], request: number) => Block[]
const toolUse = (id: string, name: string, input: object): Block => ({
  type: 'tool_use',
  id,
  name,
  input,
})

/** Navigates to /hello, then answers. */
const navigateScript: Script = (messages) =>
  messages.at(-1)!.content.some((block) => block.type === 'tool_result')
    ? [{ type: 'text', text: 'Opened the test page.' }]
    : [toolUse('toolu_1', 'navigate', { url: `${origin}/hello` })]
let script: Script

test.beforeAll(async () => {
  pages = createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html' })
    response.end(
      request.url === '/hello'
        ? '<!doctype html><title>Test page</title><h1>Hello from the test server</h1>'
        : request.url === '/form'
          ? `<!doctype html><title>Form</title>
             <input id="q" aria-label="Search"> <input id="pw" type="password" aria-label="Password">
             <a id="go" href="/hello">Go to hello</a>`
          : '<!doctype html><title>Other</title><p>Another page</p>',
    )
  })
  await new Promise<void>((resolve) => pages.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(pages.address() as AddressInfo).port}`

  // The model behind the fake Claude Code CLI: each step's content, from the test's script.
  model = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk) => (raw += chunk))
    request.on('end', () => {
      const body = JSON.parse(raw)
      requests.push({ body })
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ content: script(body.messages, requests.length) }))
    })
  })
  await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', resolve))
})

test.beforeEach(() => {
  requests = []
  script = navigateScript
})

test.afterAll(async () => {
  await Promise.all(
    [pages, model].map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  )
})

// A fresh profile per launch: settings, history and skills don't leak between tests. The assistant
// runs through the fake Claude Code CLI; an API key in the environment must never reach it.
const launch = (env: Record<string, string> = {}, profile = newProfile()) =>
  electron.launch({
    args: [...args, `--user-data-dir=${profile}`],
    env: {
      ...process.env,
      ANTHROPIC_API_KEY: 'sk-ant-e2e-test',
      CLAUDE_CLI_PATH: resolve(import.meta.dirname, 'fixtures/fake-claude.mjs'),
      FAKE_CLAUDE_MODEL_URL: `http://127.0.0.1:${(model.address() as AddressInfo).port}/`,
      ...env,
    },
  })

/** URL of the page the window shows. */
const shownPage = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children
    return (view as Electron.WebContentsView).webContents.getURL()
  })
const pageUrls = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow, webContents }) => {
    const chromeUi = BrowserWindow.getAllWindows()[0]!.webContents
    return webContents
      .getAllWebContents()
      .filter((contents) => contents !== chromeUi)
      .map((contents) => contents.getURL())
  })

/** Bounds of the page view, or null before the first page is loaded. */
const pageBounds = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]!
    const [view] = window.contentView.children
    return view ? { ...view.getBounds(), windowWidth: window.getContentSize()[0]! } : null
  })

async function openPrompt(app: ElectronApplication, window: Page) {
  const prompt = window.getByRole('textbox', { name: 'Prompt' })
  await expect(async () => {
    await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()!.getMenuItemById('prompt-sidebar')!.click(),
    )
    await expect(prompt).toBeFocused({ timeout: 1000 })
  }).toPass()
  return prompt
}

test('/help shows what to type, lists everything and explains one name, without the model', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const prompt = await openPrompt(app, window)
    await prompt.fill('/help')
    await prompt.press('Enter')
    const help = window.getByRole('region', { name: 'Help' }).last()
    await expect(help).toContainText('You can type three things')
    await expect(help).not.toContainText('go_back')
    await prompt.fill('/new')
    await prompt.press('Enter')
    await prompt.fill('/help all')
    await prompt.press('Enter')
    await expect(help).toContainText('search_history [query] [bookmarked]')
    await expect(help).toContainText('/page-access on|off')
    await expect(help).toContainText('/link-summaries')
    // Longer than the panel: it starts at its first line.
    await expect(help.getByText('Commands (type them in the prompt)')).toBeVisible()
    expect(
      await window
        .locator('.conversation-items')
        .evaluate((list) => list.scrollHeight > list.clientHeight && list.scrollTop < 5),
    ).toBe(true)

    await prompt.fill('/help click')
    await prompt.press('Enter')
    await expect(help).toContainText('selector – string, required')
    await expect(help).toContainText('{"selector":"#search-button"}')
    expect(requests).toHaveLength(0)
  } finally {
    await app.close()
  }
})

test('a URL navigates without any model request', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const prompt = await openPrompt(app, window)
    await prompt.fill(`${origin}/hello`)
    await prompt.press('Enter')
    await expect.poll(() => pageUrls(app)).toContain(`${origin}/hello`)
    expect(requests).toHaveLength(0)
  } finally {
    await app.close()
  }
})

test('zooming the chrome UI keeps the page view next to the assistant panel', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const prompt = await openPrompt(app, window)
    await prompt.fill(`${origin}/hello`)
    await prompt.press('Enter')
    await expect.poll(() => pageUrls(app)).toContain(`${origin}/hello`)

    const zoom = (label: string) =>
      app.evaluate(({ BrowserWindow, Menu }, label) => {
        const view = Menu.getApplicationMenu()!.items.find((item) => item.label === 'View')!
        view.submenu!.items.find((item) => item.label === label && item.visible)!.click()
        return BrowserWindow.getAllWindows()[0]!.webContents.getZoomFactor()
      }, label)
    // The page view's right edge and the panel's left edge, both in window pixels.
    const edges = async () => {
      const factor = await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.webContents.getZoomFactor(),
      )
      const page = (await pageBounds(app))!
      const panel = (await window.getByRole('complementary', { name: 'Assistant' }).boundingBox())!
      return {
        page: page.x + page.width,
        panel: Math.round(panel.x * factor),
      }
    }
    const meets = async () => {
      const { page, panel } = await edges()
      return Math.abs(page - panel) <= 1
    }

    expect(await zoom('Zoom Out')).toBeCloseTo(0.9)
    expect(await zoom('Zoom Out')).toBeCloseTo(0.8)
    await expect.poll(meets).toBe(true)
    expect(await zoom('Zoom In')).toBeCloseTo(0.9)
    expect(await zoom('Zoom In')).toBeCloseTo(1)
    expect(await zoom('Zoom In')).toBeCloseTo(1.1)
    await expect.poll(meets).toBe(true)
    expect(await zoom('Actual Size')).toBe(1)
    await expect.poll(meets).toBe(true)

    // In and back out before the chrome UI has drawn: it ends as it was and reports nothing new,
    // so main has to lay the page out again by itself.
    await app.evaluate(({ BrowserWindow, Menu }) => {
      const view = Menu.getApplicationMenu()!.items.find((item) => item.label === 'View')!
      const click = (label: string) =>
        view.submenu!.items.find((item) => item.label === label && item.visible)!.click()
      click('Zoom In')
      BrowserWindow.getAllWindows()[0]!.emit('resize')
      click('Actual Size')
    })
    await window.waitForTimeout(300)
    expect(await meets()).toBe(true)
  } finally {
    await app.close()
  }
})

test('Ctrl+mouse wheel zooms what is under the pointer, and Actual Size resets both', async () => {
  test.skip(process.platform === 'darwin', 'Chromium does not zoom with the wheel on macOS')
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const prompt = await openPrompt(app, window)
    await prompt.fill(`${origin}/hello`)
    await prompt.press('Enter')
    await expect.poll(() => pageUrls(app)).toContain(`${origin}/hello`)

    const turn = (over: 'page' | 'ui', ticks: number, ctrl = true) =>
      app.evaluate(
        ({ BrowserWindow }, { over, ticks, ctrl }) => {
          const window = BrowserWindow.getAllWindows()[0]!
          const view = window.contentView.children[0] as Electron.WebContentsView
          const contents = over === 'page' ? view.webContents : window.webContents
          contents.sendInputEvent({
            type: 'mouseWheel',
            x: 20,
            y: 20,
            deltaY: ticks * 120,
            wheelTicksY: ticks,
            canScroll: true,
            modifiers: ctrl ? ['control'] : [],
          })
        },
        { over, ticks, ctrl },
      )
    const factors = () =>
      app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows()[0]!
        const view = window.contentView.children[0] as Electron.WebContentsView
        return { ui: window.webContents.getZoomFactor(), page: view.webContents.getZoomFactor() }
      })

    // A simulated turn can count as two notches (a real one is one), so only directions are checked;
    // the steps are in zoom.test.ts.
    await expect(async () => {
      await turn('page', 1)
      await expect.poll(async () => (await factors()).page, { timeout: 500 }).toBeGreaterThan(1)
    }).toPass()
    expect((await factors()).ui).toBe(1)
    await turn('ui', -1)
    await expect.poll(async () => (await factors()).ui).toBeLessThan(1)
    await window.waitForTimeout(300)
    const before = await factors()
    expect(before.page).toBeGreaterThan(1)
    // Without Ctrl the wheel only scrolls.
    await turn('page', 1, false)
    await window.waitForTimeout(300)
    expect(await factors()).toEqual(before)

    await app.evaluate(({ Menu }) => {
      const view = Menu.getApplicationMenu()!.items.find((item) => item.label === 'View')!
      view.submenu!.items.find((item) => item.label === 'Actual Size')!.click()
    })
    await expect.poll(factors).toEqual({ ui: 1, page: 1 })
  } finally {
    await app.close()
  }
})

test('the native menu bar is hidden, on Alt too; its shortcuts work and /menu runs its items', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const prompt = await openPrompt(app, window)
    expect(
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.isMenuBarVisible(),
      ),
    ).toBe(process.platform === 'darwin')
    await prompt.fill(`${origin}/hello`)
    await prompt.press('Enter')
    await expect.poll(() => pageUrls(app)).toContain(`${origin}/hello`)

    // Ctrl+Alt+I pressed in the page focuses the prompt.
    const pressInPage = (keys: { keyCode: string; modifiers?: ('control' | 'alt')[] }[]) =>
      app.evaluate(({ BrowserWindow }, keys) => {
        const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children
        const page = (view as Electron.WebContentsView).webContents
        page.focus()
        for (const key of keys) {
          page.sendInputEvent({ type: 'keyDown', ...key })
          page.sendInputEvent({ type: 'keyUp', ...key })
        }
      }, keys)
    await pressInPage([{ keyCode: 'I', modifiers: ['control', 'alt'] }])
    await expect(prompt).toBeFocused()

    // Ctrl+Alt+B in the page hides the assistant and keeps the page focused; again shows it.
    const assistant = window.getByRole('complementary', { name: 'Assistant' })
    await pressInPage([{ keyCode: 'B', modifiers: ['control', 'alt'] }])
    await expect(assistant).toBeHidden()
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) => {
          const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children
          return (view as Electron.WebContentsView).webContents.isFocused()
        }),
      )
      .toBe(true)
    await pressInPage([{ keyCode: 'B', modifiers: ['control', 'alt'] }])
    await expect(assistant).toBeVisible()
    await expect(prompt).toBeFocused()

    // Alt doesn't bring the native menu bar out: it belongs to shortcuts such as Alt+→.
    if (process.platform !== 'darwin') {
      const nativeBar = () =>
        app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isMenuBarVisible())
      await pressInPage([{ keyCode: 'Alt' }])
      await window.waitForTimeout(300)
      expect(await nativeBar()).toBe(false)
      expect((await pageBounds(app))!.y).toBe(RIBBON)
      await openPrompt(app, window)
    }

    // /menu walks the menu level by level with suggestions, then runs the item.
    await prompt.fill('/menu v')
    await prompt.press('Tab')
    await expect(prompt).toHaveValue('/menu view ')
    await expect(window.getByRole('option', { name: /View › Zoom In/ })).toBeVisible()
    await prompt.fill('/menu view zoom-i')
    await prompt.press('Tab')
    await expect(prompt).toHaveValue('/menu view zoom-in')
    await prompt.press('Enter')
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0]!.webContents.getZoomFactor(),
        ),
      )
      .toBeCloseTo(1.1)
    await expect(prompt).toHaveValue('')

    await prompt.fill('/menu view nope')
    await prompt.press('Enter')
    await expect(window.getByRole('alert')).toContainText('Pick one of:')
    expect(requests).toHaveLength(0)
  } finally {
    await app.close()
  }
})

test('Ctrl+Alt+B hides and shows the assistant, Ctrl+B the stacks, and the page view follows each time', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const prompt = await openPrompt(app, window)
    await prompt.fill(`${origin}/hello`)
    await prompt.press('Enter')
    await expect.poll(() => pageUrls(app)).toContain(`${origin}/hello`)

    const assistant = window.getByRole('complementary', { name: 'Assistant' })
    const stacks = window.getByRole('complementary', { name: 'Page list' })
    /**
     * Presses Ctrl+Alt+B (without `alt` Ctrl+B) in the page view or in the chrome UI, as keyboard
     * input to that view.
     */
    const pressB = (target: 'page' | 'chrome', repeat = false, alt = true) =>
      app.evaluate(
        ({ BrowserWindow }, { target, repeat, alt }) => {
          const window = BrowserWindow.getAllWindows()[0]!
          const [view] = window.contentView.children
          const contents =
            target === 'page' ? (view as Electron.WebContentsView).webContents : window.webContents
          contents.focus()
          const modifiers: ('control' | 'alt')[] = alt ? ['control', 'alt'] : ['control']
          const key = { keyCode: 'B', modifiers }
          contents.sendInputEvent({ type: 'keyDown', ...key })
          if (repeat) {
            contents.sendInputEvent({
              type: 'keyDown',
              ...key,
              modifiers: [...modifiers, 'isautorepeat'],
            })
          }
          contents.sendInputEvent({ type: 'keyUp', ...key })
        },
        { target, repeat, alt },
      )
    // The page view reaches the window's right edge when the assistant is hidden, and ends where it
    // starts when shown; likewise on the left with the stacks.
    const toRightEdge = async () => {
      const page = (await pageBounds(app))!
      return page.x + page.width === page.windowWidth
    }
    const besideStacks = async () => {
      const page = (await pageBounds(app))!
      const box = await stacks.boundingBox()
      return box !== null && Math.abs(page.x - Math.round(box.x + box.width)) <= 1
    }
    const besidePanel = async () => {
      const page = (await pageBounds(app))!
      const panel = await assistant.boundingBox()
      return (
        panel !== null &&
        page.width < page.windowWidth &&
        Math.abs(page.x + page.width - Math.round(panel.x)) <= 1
      )
    }
    const hidden = async () => {
      await expect(assistant).toBeHidden()
      await expect.poll(toRightEdge).toBe(true)
    }
    const shown = async () => {
      await expect(assistant).toBeVisible()
      await expect.poll(besidePanel).toBe(true)
      await expect(prompt).toBeFocused()
    }

    await expect.poll(besidePanel).toBe(true)
    // Covered by a full-width page view, a throttled chrome UI is marked hidden and stops
    // rendering, so it never reports the page area shrinking when the panel comes back. Playwright
    // can't show that: while it is attached the chrome UI counts as captured and is never hidden.
    expect(
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.webContents.getBackgroundThrottling(),
      ),
    ).toBe(false)
    // From the page, several times over: each press toggles once and the page view follows.
    for (let round = 0; round < 3; round++) {
      await pressB('page')
      await hidden()
      await pressB('page')
      await shown()
    }
    // From the prompt (chrome UI focused), then back from the page.
    await pressB('chrome')
    await hidden()
    await pressB('page')
    await shown()
    // A held key doesn't toggle again.
    await pressB('page', true)
    await hidden()
    await pressB('page', true)
    await shown()
    // File → Assistant Prompt shows a hidden panel too.
    await pressB('page')
    await hidden()
    await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()!.getMenuItemById('prompt-sidebar')!.click(),
    )
    await shown()
    // A resized panel comes back at its new width.
    await assistant.getByRole('separator', { name: 'Resize assistant' }).focus()
    await window.keyboard.press('ArrowLeft')
    await window.keyboard.press('ArrowLeft')
    await expect.poll(besidePanel).toBe(true)
    const width = (await assistant.boundingBox())!.width
    await pressB('page')
    await hidden()
    await pressB('page')
    await shown()
    expect((await assistant.boundingBox())!.width).toBe(width)

    // Ctrl+B does the same for the stacks on the left, without moving focus or the assistant.
    await expect.poll(besideStacks).toBe(true)
    for (const target of ['page', 'chrome', 'page'] as const) {
      await pressB(target, target === 'page', false)
      await expect(stacks).toBeHidden()
      await expect.poll(async () => (await pageBounds(app))!.x).toBe(0)
      await expect(assistant).toBeVisible()
      await expect.poll(besidePanel).toBe(true)
      await pressB(target, target === 'page', false)
      await expect(stacks).toBeVisible()
      await expect.poll(besideStacks).toBe(true)
    }
    // Both hidden: the page fills the window.
    await pressB('page', false, false)
    await pressB('page')
    await hidden()
    await expect.poll(async () => (await pageBounds(app))!.x).toBe(0)

    // In a window too narrow for both panels the page still starts where the stacks end.
    await pressB('page')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(520, 600))
    await expect.poll(async () => (await pageBounds(app))!.x).toBe(0)
    await pressB('page', false, false)
    await expect.poll(besideStacks).toBe(true)
  } finally {
    await app.close()
  }
})

test('a question runs the assistant, which drives the browser and stores the action as a macro', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const prompt = await openPrompt(app, window)
    await prompt.fill('open the test page')
    await prompt.press('Enter')

    const conversation = window.getByRole('region', { name: 'Conversation' })
    await expect(conversation).toContainText('Opened the test page.')
    await expect.poll(() => pageUrls(app)).toEqual([`${origin}/hello`])
    expect(requests).toHaveLength(2)
    // Through the CLI, with its own login: Antimony's environment key is stripped.
    expect(requests[0]!.body.hasApiKey).toBe(false)
    // Page access is off by default: navigation tools only.
    expect(requests[0]!.body.tools.map((tool) => tool.name)).not.toContain('read_page')

    // The page sits between the stacks and the assistant panel and keeps its size while the conversation grows.
    await expect(window.getByRole('status')).toHaveCount(0)
    // The page view follows the acting frame's removal a moment after the status line goes.
    await expect.poll(() => pageBounds(app)).toMatchObject({ x: 280, y: RIBBON })
    const before = (await pageBounds(app))!
    expect(before.width).toBeLessThan(before.windowWidth - 250)
    await prompt.fill('open the test page again, please')
    await prompt.press('Enter')
    await expect(conversation.getByText('Opened the test page.')).toHaveCount(2)
    await expect(window.getByRole('status')).toHaveCount(0)
    await expect.poll(() => pageBounds(app)).toEqual(before)
    requests.length = 0

    // No way to save a run by hand: the assistant stores macros when asked.
    await expect(window.getByRole('button', { name: /Save as skill/ })).toHaveCount(0)
    script = (messages) =>
      messages.at(-1)!.content.some((block) => block.type === 'tool_result')
        ? [{ type: 'text', text: 'Saved /testpage <path>.' }]
        : [
            toolUse('toolu_2', 'save_macro', {
              name: 'testpage',
              description: 'Open a test page',
              params: [{ name: 'path', hint: 'page path' }],
              steps: [{ tool: 'navigate', input: { url: `${origin}/{{path}}` } }],
            }),
          ]
    await prompt.fill('store opening a test page as macro /testpage, with the path as parameter')
    await prompt.press('Enter')
    await expect(conversation).toContainText('Saved /testpage <path>.')
    expect(requests[0]!.body.tools.map((tool) => tool.name)).toContain('save_macro')
    requests.length = 0

    await prompt.fill(`${origin}/other`)
    await prompt.press('Enter')
    // In a stack of its own: the page before stays open.
    const openPages = async () => (await pageUrls(app)).sort()
    await expect.poll(openPages).toEqual([`${origin}/hello`, `${origin}/other`])

    // Typing the macro hints its argument and runs it without the model.
    await openPrompt(app, window)
    await prompt.fill('/testpage')
    await expect(window.getByRole('option', { name: /\/testpage/ })).toBeVisible()
    await expect(window.getByTestId('prompt-hint')).toContainText('<path: page path>')
    await prompt.press('Escape')
    await prompt.fill('/testpage hello')
    await prompt.press('Enter')
    // The page it was on before stays loaded behind it.
    const opened = ['/hello', '/hello', '/other'].map((path) => `${origin}${path}`)
    await expect.poll(openPages).toEqual(opened)
    expect(requests).toHaveLength(0)
  } finally {
    await app.close()
  }
})

test('an answer is formatted, and its links go to open stacks and pages or open an address', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const prompt = await openPrompt(app, window)
    await prompt.fill(`${origin}/hello`)
    await prompt.press('Enter')
    const current = () =>
      window.evaluate(async () => {
        const { antimony } = globalThis as unknown as { antimony: AntimonyApi }
        return (await antimony.stacks.state()).current?.name
      })
    await expect.poll(current).toBe('test-page')
    await openPrompt(app, window)
    await prompt.fill(`${origin}/other`)
    await prompt.press('Enter')
    await expect.poll(current).toBe('other')

    script = () => [
      {
        type: 'text',
        text: `Two are open:\n\n- **@test-page** says hello\n- [The other page](@other/other)\n- [Search form](${origin}/form) isn't open\n\n<img src="${origin}/pixel">`,
      },
    ]
    await openPrompt(app, window)
    await prompt.fill('show all pages about tests')
    await prompt.press('Enter')
    const answer = window.locator('.turn.assistant')
    await expect(answer.getByRole('listitem')).toHaveCount(3)
    await expect(answer.locator('strong')).toHaveText('@test-page')
    await expect(answer).not.toContainText('**')
    await expect(answer.locator('img')).toHaveCount(0)

    await answer.getByRole('button', { name: '@test-page' }).click()
    await expect.poll(current).toBe('test-page')
    await answer.getByRole('button', { name: 'The other page' }).click()
    await expect.poll(current).toBe('other')
    await answer.getByRole('link', { name: 'Search form' }).click()
    await expect.poll(() => pageUrls(app)).toContain(`${origin}/form`)
    // The chrome UI itself went nowhere.
    await expect(answer).toBeVisible()
  } finally {
    await app.close()
  }
})

test('the model picker offers the Claude model strengths, all run through the CLI', async () => {
  const app = await launch({ FAKE_CLAUDE_MODEL_URL: '' })
  try {
    const window = await app.firstWindow()
    const prompt = await openPrompt(app, window)
    const picker = window.getByRole('button', { name: /^Model:/ })
    await expect(picker).toHaveText('Claude Sonnet 5.5')
    await picker.click()
    const models = window.getByRole('menu', { name: 'Model' }).getByRole('menuitemradio')
    await expect(models).toHaveText([/^Haiku 4\.5/, /^Sonnet 5\.5/, /^Opus 5\.5/])
    // Inside the panel: the page's view covers what is drawn beside it.
    const panel = (await window.getByRole('complementary', { name: 'Assistant' }).boundingBox())!
    const menu = (await window.getByRole('menu', { name: 'Model' }).boundingBox())!
    expect(menu.x).toBeGreaterThanOrEqual(panel.x)
    expect(menu.x + menu.width).toBeLessThanOrEqual(panel.x + panel.width)
    await models.first().click()
    await expect(picker).toHaveText('Claude Haiku 4.5')

    // The fake CLI without a model script: "open <url>" calls navigate over MCP.
    await prompt.fill(`open ${origin}/hello`)
    await prompt.press('Enter')
    const conversation = window.getByRole('region', { name: 'Conversation' })
    await expect(conversation).toContainText(`Opened ${origin}/hello`)
    await expect.poll(() => pageUrls(app)).toEqual([`${origin}/hello`])
  } finally {
    await app.close()
  }
})

test('a fresh profile opens the welcome page, which tests the CLI and picks the model', async () => {
  const app = await launch({}, newProfile({ welcome: true }))
  try {
    const window = await app.firstWindow()
    const welcome = window.getByRole('region', { name: 'Welcome' })
    await expect(welcome).toBeVisible()
    // The page area is covered: the welcome page takes the place of the page view.
    await welcome.getByRole('button', { name: 'No, not yet' }).click()
    await expect(welcome).toContainText('npm install -g @anthropic-ai/claude-code')
    await welcome.getByRole('button', { name: /installed it – test it/ }).click()
    const checks = welcome.getByRole('status', { name: 'Claude Code CLI test' })
    await expect(checks).toContainText(/Answers with Sonnet 5\.5 in \d+\.\d s/)
    await expect(checks.getByRole('listitem')).toHaveCount(3)
    for (const line of await checks.getByRole('listitem').all()) {
      await expect(line).toHaveAttribute('data-state', 'ok')
    }
    // The test request had no browsing data and no tools.
    expect(requests).toHaveLength(0)

    await welcome.getByRole('button', { name: 'Next' }).click()
    await welcome.getByRole('radio', { name: /Opus 5\.5/ }).check()
    await expect(window.getByRole('button', { name: 'Model: Claude Opus 5.5' })).toBeVisible()
    await welcome.getByRole('button', { name: 'Next' }).click()
    // The Theme step can be skipped; the system look stays.
    await expect(welcome).toContainText('What should the browser look like for you?')
    await welcome.getByRole('button', { name: 'Next' }).click()
    // The Import step can be skipped too; nothing is imported without choosing a file.
    await expect(welcome).toContainText('Bring your history from Edge')
    await expect(welcome.getByRole('button', { name: 'Choose file…' })).toBeVisible()
    await welcome.getByRole('button', { name: 'Next' }).click()
    await expect(welcome).toContainText('Using the prompt')
    await welcome.getByRole('button', { name: 'Next' }).click()
    await expect(welcome).toContainText('store it as /wiki')
    await welcome.getByRole('button', { name: 'Start browsing' }).click()
    await expect(welcome).toBeHidden()

    // /welcome brings it back.
    const prompt = await openPrompt(app, window)
    await prompt.fill('/welcome')
    await prompt.press('Enter')
    await expect(welcome).toBeVisible()
  } finally {
    await app.close()
  }
})

test('the welcome page picks a theme from screenshots; it persists and /settings resets it', async () => {
  const profile = newProfile({ welcome: true })
  const panelBg = (window: Page) =>
    window.evaluate(() => document.documentElement.style.getPropertyValue('--panel-bg'))
  let app = await launch({ FAKE_CLAUDE_MODEL_URL: '' }, profile)
  try {
    const window = await app.firstWindow()
    const welcome = window.getByRole('region', { name: 'Welcome' })
    await welcome.getByRole('button', { name: '4 · Theme' }).click()
    await welcome.getByRole('button', { name: 'Light, for astigmatism' }).click()
    const gallery = welcome.getByRole('radiogroup', { name: 'Themes' })
    await expect(gallery.getByRole('radio')).toHaveCount(2)
    // Real captures of the window, and the window is back to the system look afterwards.
    for (const image of await gallery.locator('img').all()) {
      await expect(image).toHaveAttribute('src', /^data:image\/jpeg;base64,/)
      expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(100)
    }
    expect(await panelBg(window)).toBe('')
    await gallery.getByRole('radio', { name: /Warm paper/ }).click()
    await expect.poll(() => panelBg(window)).toBe('#f6efe0')
    await welcome.getByRole('button', { name: 'Close welcome page' }).click()
  } finally {
    await app.close()
  }

  app = await launch({ FAKE_CLAUDE_MODEL_URL: '' }, profile)
  try {
    const window = await app.firstWindow()
    await expect.poll(() => panelBg(window)).toBe('#f6efe0')
    const prompt = await openPrompt(app, window)
    await prompt.fill('/settings theme default')
    await prompt.press('Enter')
    await expect.poll(() => panelBg(window)).toBe('')
  } finally {
    await app.close()
  }
})

test('the debugger shows requests, responses and tool calls', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const prompt = await openPrompt(app, window)
    await prompt.fill('open the test page')
    await prompt.press('Enter')
    await expect(window.getByRole('region', { name: 'Conversation' })).toContainText('Opened')

    const widths = () =>
      app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows()[0]!
        const [content = 0] = window.getContentSize()
        return { content, page: window.contentView.children[0]?.getBounds().width ?? 0 }
      })
    // The stacks take the left edge (280 px at start), the assistant panel the right one (400 px).
    // Polled: the page view's bounds follow the chrome UI's reported insets, which can arrive a
    // moment after the conversation finishes (CI once measured 404 instead of 400 here, before the stacks had a panel).
    await expect
      .poll(async () => {
        const { content, page } = await widths()
        return content - page
      })
      .toBe(680)
    // Room for the debugger: the page never gets narrower than 240 px.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1600, 800))
    await expect.poll(async () => (await widths()).page).toBeGreaterThan(700)
    const start = await widths()
    await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()!.getMenuItemById('toggle-debugger')!.click(),
    )
    const panel = window.getByRole('complementary', { name: 'Assistant debugger' })
    await expect(panel).toBeVisible()
    for (const type of ['request', 'response', 'tool-call', 'tool-result', 'done']) {
      await expect(
        panel.locator('.debug-type', { hasText: new RegExp(`^${type}$`) }).first(),
      ).toBeVisible()
    }
    // The page view narrows to make room for the debugger, next to the assistant panel.
    await expect.poll(async () => start.page - (await widths()).page).toBeGreaterThanOrEqual(280)
  } finally {
    await app.close()
  }
})

test('with page access, the assistant reads the page and acts on it only after approval', async () => {
  script = (messages, request) => {
    switch (request) {
      case 1:
        return [toolUse('t1', 'read_page', {}), toolUse('t2', 'screenshot', {})]
      case 2:
        return [
          toolUse('t3', 'type_text', { selector: '#pw', text: 'hunter2' }),
          toolUse('t4', 'type_text', { selector: '#q', text: 'cats' }),
        ]
      case 3:
        return [toolUse('t5', 'click', { selector: '#go' })]
      default:
        return [{ type: 'text', text: `Done after ${messages.length} messages.` }]
    }
  }
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const prompt = await openPrompt(app, window)
    await prompt.fill(`${origin}/form`)
    await prompt.press('Enter')
    await expect.poll(() => pageUrls(app)).toEqual([`${origin}/form`])

    // Shown simplified: it reads the page underneath, and acting gives the page itself back.
    const form = app.windows().find((candidate) => candidate.url() === `${origin}/form`)!
    await form.evaluate(() => document.body.append('Words enough to simplify the page. '.repeat(3)))
    await window.locator('.ribbon').getByRole('button', { name: 'Viewer mode' }).click()
    const covered = () => form.evaluate(() => document.body.inert)
    await expect.poll(covered).toBe(true)

    await openPrompt(app, window)
    await window.getByRole('button', { name: 'Add context' }).click()
    await window.getByRole('button', { name: 'This page' }).click()
    await expect(window.getByRole('list', { name: 'Context' })).toContainText('This pageForm')
    await prompt.fill('search for cats, then go to hello')
    await prompt.press('Enter')

    // Typing into the search field needs approval; the password field is refused without asking.
    const approval = window.getByRole('alertdialog', { name: 'Approve action' })
    await expect(approval).toContainText('Type "cats" into')
    await approval.getByRole('button', { name: 'Allow', exact: true }).click()

    // The click asks again; meanwhile the text is in the search field, not the password field.
    await expect(approval).toContainText('Click link "Go to hello"')
    expect(await covered()).toBe(false)
    const page = app.windows().find((candidate) => candidate.url() === `${origin}/form`)!
    await expect(page.locator('#q')).toHaveValue('cats')
    await expect(page.locator('#pw')).toHaveValue('')
    await approval.getByRole('button', { name: 'Allow', exact: true }).click()
    await expect(window.getByRole('region', { name: 'Conversation' })).toContainText('Done after')

    // read_page and screenshot results reached the model, page content marked as untrusted.
    const readResults = JSON.stringify(requests[1]!.body.messages.at(-1))
    expect(readResults).toContain('<untrusted_page_content>')
    expect(readResults).toContain('#go')
    expect(readResults).toContain('"media_type":"image/jpeg"')
    const typeResults = JSON.stringify(requests[2]!.body.messages.at(-1))
    expect(typeResults).toContain('Refused: this is a password or payment field')
    expect(requests[0]!.body.tools.map((tool) => tool.name)).toContain('click')

    // The click followed the link.
    await expect.poll(() => shownPage(app)).toBe(`${origin}/hello`)
    await expect(window.getByRole('alertdialog')).toBeHidden()
  } finally {
    await app.close()
  }
})

test('a page dragged from the list and one picked with + go with the request, as history has them', async () => {
  script = () => [{ type: 'text', text: 'Compared.' }]
  const app = await launch()
  try {
    const window = await app.firstWindow()
    const prompt = await openPrompt(app, window)
    for (const path of ['hello', 'other', 'form']) {
      await prompt.fill(`${origin}/${path}`)
      await prompt.press('Enter')
      await expect.poll(() => pageUrls(app)).toContain(`${origin}/${path}`)
      await expect(window.getByTestId('page-info')).toContainText(`/${path}`)
      // History reads the page a moment after it loaded.
      await expect
        .poll(() =>
          window.evaluate(async () => {
            const { antimony } = globalThis as unknown as { antimony: AntimonyApi }
            return (await antimony.history.current())?.title ?? ''
          }),
        )
        .not.toBe('')
    }
    const context = window.getByRole('list', { name: 'Context' }).getByRole('listitem')
    await window.getByRole('button', { name: 'Add context' }).click()
    await window.getByRole('searchbox', { name: 'Find an open page' }).fill('test page')
    await window.keyboard.press('Enter')
    await expect(context).toHaveText([/^Test page/])
    // The page on screen, dragged from the list of pages, is read live.
    await window
      .getByRole('treeitem', { name: 'Form' })
      .dragTo(window.getByRole('group', { name: 'Prompt' }))
    await expect(context).toHaveText([/^This pageForm/, /^Test page/])
    await window.getByRole('button', { name: 'Remove this page' }).click()
    await expect(context).toHaveText([/^Test page/])

    await prompt.fill('what does it say?')
    await prompt.press('Enter')
    await expect(window.getByRole('region', { name: 'Conversation' })).toContainText('Compared.')
    await expect(context).toHaveCount(0)
    const sent = JSON.stringify(requests[0]!.body.messages[0]!.content)
    expect(sent).toContain('<attached_page>')
    expect(sent).toContain('Hello from the test server')
  } finally {
    await app.close()
  }
})

test('/import-edge imports an Edge export and groups its pages into stacks by topic', async () => {
  const profile = newProfile()
  const csv = join(mkdtempSync(join(tmpdir(), 'antimony-edge-')), 'Edge browsing data.csv')
  writeFileSync(
    csv,
    [
      'url,title,visit time',
      'https://sourdough.example/start,Sourdough starter,2026-09-01T08:00:00Z',
      'https://sourdough.example/recipes,Sourdough recipes,2026-09-01T08:05:00Z',
      'https://flour.example/types,Flour types,2026-09-01T08:10:00Z',
      'https://other.example/lone,A lone page,2026-09-02T09:00:00Z',
    ].join('\n'),
  )
  const app = await launch({}, profile)
  try {
    const window = await app.firstWindow()
    const prompt = await openPrompt(app, window)
    await prompt.fill(`/import-edge ${csv}`)
    await prompt.press('Enter')
    const row = window.locator('.turn.tool', { hasText: `Import browsing data from ${csv}` })
    await expect(row).toBeVisible()
    // The topic request takes a CLI start, so the row is done only a moment later.
    await expect(row.getByLabel('ok')).toBeVisible({ timeout: 20_000 })
    await expect(window.getByRole('alert')).toHaveCount(0)
    // The topic request goes to the CLI directly, not through the model loop that runs tools.
    expect(requests).toHaveLength(0)
  } finally {
    await app.close()
  }
  const saved = JSON.parse(readFileSync(join(profile, 'stacks.json'), 'utf8')) as {
    stacks: { name: string; imported?: number; nodes: object }[]
  }
  const imported = saved.stacks.filter((stack) => stack.imported)
  expect(imported.map((stack) => stack.name)).toEqual(['bread'])
  expect(Object.keys(imported[0]!.nodes)).toHaveLength(4)
})
