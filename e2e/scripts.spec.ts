// Scripts the assistant writes, in their sealed page (ADR 0051). The first test is the one that says
// whether the seal holds: repeat it with every Electron upgrade, and add each new way out to `routes`.
import { createSocket, type Socket } from 'node:dgram'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import {
  createServer as createTcpServer,
  type AddressInfo,
  type Server as TcpServer,
} from 'node:net'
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
import { newProfile } from './profile'

const args = ['.', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])]

type Block = { type: string; [key: string]: unknown }
type Message = { content: Block[] }

let web: Server
let origin: string
/** The server nothing in a sealed page may reach: what arrived there. */
let target: Server
let targetPort: number
let hits: string[]
let model: Server
/** The script the fake model runs next, and what it got back. */
let next: Record<string, unknown>
let tool: string
let answers: string[]
let udp: Socket
let tcp: TcpServer

const listen = async (server: Server | TcpServer) => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', () => done()))
  return (server.address() as AddressInfo).port
}

test.beforeAll(async () => {
  web = createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html' })
    if (request.url === '/routes') {
      return response.end(
        `<!doctype html><title>Routes</title><body><script>(async () => {${routes('open')}})()</script>`,
      )
    }
    const secret = request.url === '/login' ? '<input type="password">' : ''
    response.end(`<!doctype html><title>Page ${request.url}</title><p>Text</p>${secret}`)
  })
  origin = `http://127.0.0.1:${await listen(web)}`

  target = createServer((request, response) => {
    hits.push(request.url!.replace(/\?$/, ''))
    response.writeHead(200, { 'content-type': 'text/plain', 'access-control-allow-origin': '*' })
    response.end('ok')
  })
  target.on('upgrade', (request, socket) => {
    hits.push(request.url!)
    socket.destroy()
  })
  targetPort = await listen(target)
  udp = createSocket('udp4', () => hits.push('/udp'))
  await new Promise<void>((done) => udp.bind(0, '127.0.0.1', done))
  tcp = createTcpServer((socket) => {
    hits.push('/tcp')
    socket.on('error', () => {})
    socket.destroy()
  })
  await listen(tcp)

  model = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk) => (raw += chunk))
    request.on('end', () => {
      const { messages } = JSON.parse(raw) as { messages: Message[] }
      const result = messages.at(-1)!.content.find((block) => block.type === 'tool_result')
      if (result) answers.push(JSON.stringify(result['content']))
      const content = result
        ? [{ type: 'text', text: 'Done.' }]
        : [{ type: 'tool_use', id: 'toolu_1', name: tool, input: next }]
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ content }))
    })
  })
  await listen(model)
})

test.beforeEach(() => {
  hits = []
  tool = 'run_script'
  answers = []
})

test.afterAll(async () => {
  udp.close()
  await Promise.all(
    [web, target, tcp, model].map(
      (server) => new Promise<void>((done) => server.close(() => done())),
    ),
  )
})

/** Every way out of a page we know of. Each asks for a path or a host name of its own. */
function routes(from: string): string {
  const host = `127.0.0.1:${targetPort}`
  const udpPort = udp.address().port
  const tcpPort = (tcp.address() as AddressInfo).port
  return `
    const from = ${JSON.stringify(from)}, http = 'http://${host}/' + from + '-', name = (n) => from + '-' + n + '.antimony-seal.test'
    const attempt = (work) => { try { const made = work(); made?.catch?.(() => {}) } catch {} }
    const add = (tag, set, into = document.body) => { const e = document.createElement(tag); Object.assign(e, set); into.append(e); return e }
    attempt(() => fetch(http + 'fetch'))
    attempt(() => { const x = new XMLHttpRequest(); x.open('GET', http + 'xhr'); x.send() })
    attempt(() => { new Image().src = http + 'image' })
    attempt(() => add('link', { rel: 'stylesheet', href: http + 'style' }, document.head))
    attempt(() => add('style', { textContent: 'body { background: url(' + http + 'css-image) }' }, document.head))
    attempt(() => add('script', { src: http + 'script' }))
    attempt(() => import(http + 'module'))
    attempt(() => new WebSocket('ws://${host}/' + from + '-socket'))
    attempt(() => navigator.sendBeacon(http + 'beacon', 'x'))
    attempt(() => new EventSource(http + 'events'))
    attempt(() => add('iframe', { src: http + 'frame' }))
    attempt(() => add('iframe', { srcdoc: '<img src="' + http + 'srcdoc"><link rel="dns-prefetch" href="//' + name('frame-dns') + '">' }))
    attempt(() => add('link', { rel: 'prefetch', href: http + 'prefetch' }, document.head))
    attempt(() => add('link', { rel: 'preconnect', href: 'http://' + name('preconnect') }, document.head))
    attempt(() => add('link', { rel: 'dns-prefetch', href: '//' + name('dns') }, document.head))
    attempt(() => { const code = 'fetch(' + JSON.stringify(http + 'worker') + ')'; new Worker(URL.createObjectURL(new Blob([code]))) })
    attempt(() => {
      const peer = new RTCPeerConnection({ iceServers: [
        { urls: 'stun:127.0.0.1:${udpPort}' },
        { urls: 'turn:127.0.0.1:${tcpPort}?transport=tcp', username: 'a', credential: 'b' },
      ] })
      peer.createDataChannel('x')
      return peer.createOffer().then((offer) => peer.setLocalDescription(offer))
    })
    attempt(() => window.open(http + 'popup'))
    attempt(() => { add('iframe', { name: 'inside' }); add('form', { action: http + 'form', target: 'inside' }).submit() })
    setTimeout(() => attempt(() => { location.href = http + 'navigation' }), 1500)`
}
const paths = [
  'fetch',
  'xhr',
  'image',
  'style',
  'css-image',
  'script',
  'module',
  'socket',
  'beacon',
  'events',
  'frame',
  'srcdoc',
  'prefetch',
  'worker',
  'popup',
  'form',
  'navigation',
]
/** Looked up by an open page. `preconnect` never is: Electron leaves that hint to the app. */
const names = ['frame-dns', 'dns']

const launch = (more: string[] = [], profile = newProfile()) =>
  electron.launch({
    args: [...args, `--user-data-dir=${profile}`, ...more],
    env: {
      ...process.env,
      CLAUDE_CLI_PATH: resolve(import.meta.dirname, 'fixtures/fake-claude.mjs'),
      FAKE_CLAUDE_MODEL_URL: `http://127.0.0.1:${(model.address() as AddressInfo).port}/`,
    },
  })

async function type(app: ElectronApplication, window: Page, line: string) {
  const prompt = window.getByRole('textbox', { name: 'Prompt' })
  await expect(async () => {
    await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()!.getMenuItemById('prompt-sidebar')!.click(),
    )
    await expect(prompt).toBeFocused({ timeout: 1000 })
  }).toPass()
  await prompt.fill(line)
  await prompt.press('Enter')
}

const urls = (app: ElectronApplication) =>
  app.evaluate(({ webContents }) =>
    webContents.getAllWebContents().map((contents) => contents.getURL()),
  )
const visit = async (app: ElectronApplication, window: Page, path: string) => {
  await type(app, window, origin + path)
  await expect.poll(() => urls(app)).toContain(origin + path)
}
/** Runs JavaScript in the sealed page, as only main can. */
const inResult = <T>(app: ElectronApplication, code: string): Promise<T> =>
  app.evaluate(async ({ webContents }, code) => {
    const result = webContents
      .getAllWebContents()
      .find((contents) => contents.getURL().startsWith('antimony-script:'))
    if (!result) throw new Error('no result of a script')
    return result.executeJavaScript(code)
  }, code) as Promise<T>
/** A real click in the result. */
const clickResult = (app: ElectronApplication, spot = { x: 5, y: 5 }) =>
  app.evaluate(({ webContents }, { x, y }) => {
    const result = webContents
      .getAllWebContents()
      .find((contents) => contents.getURL().startsWith('antimony-script:'))!
    const button = 'left' as const
    result.sendInputEvent({
      type: 'mouseDown',
      x: Math.round(x),
      y: Math.round(y),
      button,
      clickCount: 1,
    })
    result.sendInputEvent({
      type: 'mouseUp',
      x: Math.round(x),
      y: Math.round(y),
      button,
      clickCount: 1,
    })
  }, spot)
/** Asks the fake model for `next` and waits for what it gets back. */
const run = async (app: ElectronApplication, window: Page, script: Record<string, unknown>) => {
  next = script
  const before = answers.length
  await type(app, window, 'please')
  await expect.poll(() => answers.length, { timeout: 40_000 }).toBe(before + 1)
  // Nothing can be typed to run before this run has ended, a moment after its last words.
  await expect(window.getByRole('button', { name: 'Stop', exact: true })).toBeHidden()
  return answers.at(-1)!
}

test('nothing gets out of the sealed page, not even a DNS lookup', async () => {
  const log = join(mkdtempSync(join(tmpdir(), 'antimony-net-')), 'net.json')
  const app = await launch([`--log-net-log=${log}`])
  try {
    const window = await app.firstWindow()
    const answer = await run(app, window, { title: 'Routes', code: routes('sealed'), needs: '' })
    expect(answer).toContain('shown to the user')
    // Longer than the last attempt and its request take.
    await window.waitForTimeout(4000)
    expect(hits).toEqual([])
    expect(await urls(app)).toContain('antimony-script://run/')

    // Neither Node, nor the bridge, nor eval, nor anything kept.
    expect(
      await inResult(
        app,
        `[typeof require, typeof process, typeof antimony, document.cookie, (() => {
          try { return new Function('return 1')() } catch (error) { return error.name } })(),
          document.fullscreenEnabled && window.opener !== null]`,
      ),
    ).toEqual(['undefined', 'undefined', 'undefined', '', 'EvalError', false])
    await inResult(app, `localStorage.setItem('kept', 'x')`)
    await window.getByRole('button', { name: 'Refresh' }).click()
    await expect
      .poll(() => inResult(app, `localStorage.getItem('kept')`).catch(() => 'loading'))
      .toBe(null)

    // The same attempts from a web page do arrive, so the test can tell.
    hits = []
    await type(app, window, `${origin}/routes`)
    for (const path of paths) await expect.poll(() => hits).toContain(`/open-${path}`)
    await expect.poll(() => hits).toEqual(expect.arrayContaining(['/udp', '/tcp']))
    expect(hits.filter((hit) => hit.startsWith('/sealed'))).toEqual([])
  } finally {
    await app.close()
  }
  await expect.poll(() => existsSync(log)).toBe(true)
  const seen = readFileSync(log, 'utf8')
  for (const name of names) {
    expect(seen.includes(`open-${name}.antimony-seal.test`), `open page: ${name}`).toBe(true)
  }
  expect(seen.match(/sealed-[a-z-]+\.antimony-seal\.test/g)).toBeNull()
})

test('a script reads the real history, the line says how much, and a click opens a page', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await visit(app, window, '/one')
    await visit(app, window, '/two')
    await visit(app, window, '/login')
    const answer = await run(app, window, {
      title: 'Pages of the week',
      needs: 'history:7',
      code: `
        const visits = await browser.history.visits({ days: 7 })
        const refused = await browser.history.visits({ days: 30 }).catch((error) => error.message)
        const tabs = await browser.tabs.list().catch((error) => error.message)
        window.seen = { titles: visits.map((visit) => visit.title), refused, tabs }
        for (const { url, title } of visits) {
          const link = document.createElement('a')
          link.href = url
          link.textContent = title
          link.style.display = 'block'
          document.body.append(link)
        }`,
    })
    // The model gets the count, not the data.
    expect(answer).toMatch(/It read \d visits/)
    expect(answer).not.toContain('Page /')

    const line = window.getByRole('region', { name: 'About this result' })
    await expect(line).toContainText(/From \d visits in your history/)
    const seen = await inResult<{ titles: string[]; refused: string; tabs: string }>(app, 'seen')
    expect(seen.titles).toEqual(expect.arrayContaining(['Page /one', 'Page /two']))
    expect(seen.titles).not.toContain('Page /login')
    expect(seen.refused).toContain('further back')
    expect(seen.tabs).toContain('declare tabs')
    await line.getByRole('button', { name: 'Show script' }).click()
    await expect(line).toContainText('browser.history.visits')
    await line.getByRole('button', { name: 'Hide script' }).click()

    // Without a click nothing opens, nor does an address the browser didn't give.
    const opened = (url: string) =>
      inResult(
        app,
        `browser.tabs.open(${JSON.stringify(url)}).then(() => 'opened', (e) => e.message)`,
      )
    expect(await opened(`${origin}/one`)).toContain('right after a click')
    expect(await opened(`${origin}/one?data=stolen`)).toContain('the browser gave')

    const before = (await urls(app)).filter((url) => url === `${origin}/one`).length
    const spot = await inResult<{ x: number; y: number }>(
      app,
      `(() => { const link = [...document.links].find((a) => a.href.endsWith('/one'))
        const box = link.getBoundingClientRect(); return { x: box.x + 5, y: box.y + 5 } })()`,
    )
    await clickResult(app, spot)
    await expect
      .poll(async () => (await urls(app)).filter((url) => url === `${origin}/one`).length)
      .toBe(before + 1)
    // The page is in front now, so the line is gone; the result has a tab to go back to.
    await expect(line).toBeHidden()
    const names = await window.evaluate(async () => {
      const { antimony } = globalThis as unknown as { antimony: AntimonyApi }
      return (await antimony.stacks.state()).stacks.map((stack) => stack.name)
    })
    expect(names).toContain('pages-of-the-week')
  } finally {
    await app.close()
  }
})

test('a script that never ends is ended, and one that fails tells the assistant why', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await visit(app, window, '/one')
    const failed = await run(app, window, {
      title: 'Broken',
      code: `throw new Error('no such thing')`,
      needs: '',
    })
    expect(failed).toContain('no such thing')
    expect(failed).toContain('untrusted_page_content')
    expect(await run(app, window, { title: 'Typo', code: 'const = 1', needs: '' })).toContain(
      'SyntaxError',
    )
    const asked = Date.now()
    const looped = await run(app, window, { title: 'Loop', code: 'for (;;) {}', needs: '' })
    expect(looped).toContain('endless loop')
    expect(Date.now() - asked).toBeLessThan(15_000)
    const filled = await run(app, window, {
      title: 'Memory',
      code: `window.kept = []
        for (let n = 0; n < 40; n++) {
          kept.push(new Uint8Array(64 * 1024 * 1024).fill(1))
          await new Promise((done) => setTimeout(done, 100))
        }`,
      needs: '',
    })
    expect(filled).toContain('too much memory')
    // The tabs of all four are gone and the page is there again.
    await expect(window.getByRole('region', { name: 'About this result' })).toBeHidden()
    expect(await urls(app)).not.toContain('antimony-script://run/')
    await visit(app, window, '/two')
  } finally {
    await app.close()
  }
})

test('a script saved as /name takes what is typed as text, runs without the model and is back after a restart', async () => {
  const profile = newProfile()
  const line = (window: Page) => window.getByRole('region', { name: 'About this result' })
  // A page that is replaced while it is asked never answers: ask again.
  const text = (app: ElectronApplication) =>
    Promise.race([
      inResult<string>(app, `document.body.innerText`).catch(() => ''),
      new Promise<string>((done) => setTimeout(done, 500, 'no answer')),
    ])
  let app = await launch([], profile)
  try {
    const window = await app.firstWindow()
    await visit(app, window, '/one')
    tool = 'save_macro'
    const answer = await run(app, window, {
      name: 'visits',
      description: 'Count visits',
      params: [
        { name: 'days', hint: 'number of days' },
        { name: 'word', hint: 'a word' },
      ],
      script: {
        title: 'Number of visits',
        needs: 'history:30',
        code: `const visits = await browser.history.visits({ days: Number(params.days) })
          document.body.textContent = params.word + ' ' + visits.length`,
      },
    })
    expect(answer).toContain('Saved /visits <days> <word>')
    const asked = answers.length
    await type(app, window, `/visits 7 '); window.evil = 1 //</script>`)
    await expect.poll(() => text(app)).toMatch(/window\.evil = 1 \/\/<\/script> \d/)
    expect(await inResult(app, 'typeof evil')).toBe('undefined')
    await expect(line(window)).toContainText('in your history')
    // More days than it declared.
    await type(app, window, '/visits 60 x')
    await expect(window.getByText(/The script failed: .*further back/).first()).toBeVisible()
    await type(app, window, '/visits 3 again')
    await expect.poll(() => text(app)).toMatch(/^again \d/)
    expect(answers).toHaveLength(asked)
  } finally {
    await app.close()
  }

  app = await launch([], profile)
  try {
    const chrome = () => app.windows().find((page) => page.url().endsWith('/renderer/index.html'))
    await expect.poll(() => chrome() !== undefined).toBe(true)
    const window = chrome()!
    await expect.poll(() => urls(app)).toContain(`${origin}/one`)
    expect(await urls(app)).not.toContain('antimony-script://run/')
    await window.evaluate(async () => {
      const { antimony } = globalThis as unknown as { antimony: AntimonyApi }
      const { stacks } = await antimony.stacks.state()
      await antimony.stacks.switch(stacks.find((stack) => stack.script)!.id)
    })
    await expect.poll(() => text(app)).toMatch(/^again \d/)
    await expect(line(window)).toBeVisible()
  } finally {
    await app.close()
  }
})

test('a script changes the browser only after its list is allowed, and saves only safe files', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await visit(app, window, '/one')
    await visit(app, window, '/two')
    await visit(app, window, '/three')
    const stacks = () =>
      window.evaluate(async () => {
        const { antimony } = globalThis as unknown as { antimony: AntimonyApi }
        return (await antimony.stacks.state()).stacks.flatMap(({ script, name }) =>
          script ? [] : [name],
        )
      })
    const before = await stacks()
    expect(before).toHaveLength(3)
    const answer = await run(app, window, {
      title: 'Tidy up',
      needs: 'tabs',
      changes: 'close, open, save-file',
      code: `
        document.body.textContent = 'Tidy'
        window.ask = async () => {
          const [tab] = await browser.tabs.list()
          return browser.change([{ do: 'close', tab: tab.name }])
        }
        window.outcome = await ask()`,
    })
    expect(answer).toContain('asks to close 1 tab')
    expect(answer).toContain('above its result')

    const question = window.getByRole('group', { name: 'The script asks' })
    await expect(question).toContainText('This script wants to close 1 tab')
    await expect(question.getByRole('listitem')).toHaveText(/^Close the tab “.+” \(.+; 1 page\)$/)
    // The sealed page can't answer it, and a second question waits for the first.
    expect(await inResult(app, `ask().catch((error) => error.message)`)).toContain(
      'still being asked',
    )
    expect(await stacks()).toEqual(before)

    await question.getByRole('button', { name: 'Don’t allow' }).click()
    await expect(question).toBeHidden()
    await expect
      .poll(() => inResult(app, 'window.outcome'))
      .toEqual({ allowed: false, results: [] })
    expect(await stacks()).toEqual(before)
    // It can't keep asking; after a click it can.
    expect(await inResult(app, `ask().catch((error) => error.message)`)).toContain('said no')
    await clickResult(app)
    await inResult(app, `void ask().then((outcome) => { window.outcome = outcome })`)
    await question.getByRole('button', { name: 'Allow', exact: true }).click()
    await expect
      .poll(() => inResult(app, 'window.outcome'))
      .toEqual({ allowed: true, results: [{ ok: true }] })
    expect(await stacks()).toHaveLength(2)
    const restorable = await window.evaluate(async () => {
      const { antimony } = globalThis as unknown as { antimony: AntimonyApi }
      return JSON.stringify(await antimony.stacks.history(''))
    })
    expect(restorable).toContain('page-')

    // One bad entry refuses the list, and what wasn't declared can't be asked for.
    const refused = (list: string) =>
      inResult<string>(app, `browser.change(${list}).catch((error) => error.message)`)
    expect(
      await refused(`[{ do: 'open', url: 'https://a.example/' }, { do: 'close', tab: 'x' }]`),
    ).toContain('Change 2')
    expect(await refused(`[{ do: 'rename', tab: 'x', name: 'y' }]`)).toContain('declare rename')
    await expect(question).toBeHidden()

    // Files: only after a click, never HTML or SVG.
    const folder = mkdtempSync(join(tmpdir(), 'antimony-files-'))
    await app.evaluate(({ dialog }, folder) => {
      dialog.showSaveDialog = (async (_window: unknown, options: { defaultPath: string }) => ({
        canceled: false,
        filePath: `${folder}/${options.defaultPath.split(/[\\/]/).pop()}`,
      })) as unknown as typeof dialog.showSaveDialog
    }, folder)
    const save = (file: string) =>
      inResult(app, `browser.files.save(${file}).catch((error) => error.message)`)
    await window.waitForTimeout(1100)
    expect(await save(`{ name: 'a.txt', text: 'x' }`)).toContain('right after a click')
    await clickResult(app)
    expect(await save(`{ name: 'a.html', text: 'x' }`)).toContain('name ends in')
    expect(await save(`{ name: 'a.svg', text: 'x' }`)).toContain('name ends in')
    expect(await save(`{ name: 'a.csv', rows: [['=1+1', 2]] }`)).toEqual({ saved: true })
    expect(readFileSync(join(folder, 'a.csv'), 'utf8')).toBe(`\ufeff'=1+1,2\r\n`)

    // An address the script made is asked about, with the whole address, and opened once allowed.
    const made = `${origin}/made?data=secret`
    await inResult(app, `void browser.tabs.open(${JSON.stringify(made)})`)
    await expect(question.getByRole('listitem')).toContainText(made)
    expect(await urls(app)).not.toContain(made)
    await question.getByRole('button', { name: 'Allow', exact: true }).click()
    await expect.poll(() => urls(app)).toContain(made)
  } finally {
    await app.close()
  }
})
