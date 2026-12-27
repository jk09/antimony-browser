#!/usr/bin/env node
// Lets an agent use the built browser the way a person does: it types, clicks and gets back a
// picture of the whole window, nothing else. Used by .claude/agents/first-time-user.md.
//
//   node e2e/usability/session.mjs start [--offline]   (run `npm run build` first)
//   node e2e/usability/session.mjs look | type <text> | press <key> | click <x> <y>
//   node e2e/usability/session.mjs scroll <x> <y> <dy> | wait <seconds> | stop
//
// Every command prints the path of a fresh screenshot. By default the browser has a new profile
// and uses the real web and the real Claude Code CLI. --offline (cloud sessions, CI) replaces the
// web with a few made-up pages, and the model with whoever answers these two commands:
//
//   model-next            waits for the assistant's next request and prints it
//   model-reply <file>    answers it with a JSON array of Anthropic content blocks
//
// Every request the model gets is one conversation; the fake CLI repeats only its latest turn.
// ANTIMONY_SESSION picks the session folder, so several can run at once.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const root = resolve(import.meta.dirname, '../..')
const dir = process.env.ANTIMONY_SESSION ?? join(tmpdir(), 'antimony-usability')
const portFile = join(dir, 'port')
const [command = 'look', ...rest] = process.argv.slice(2)

if (command === 'start') await start()
else if (command === 'serve') await serve()
else await send()

/** Starts the browser in the background and waits until it can be used. */
async function start() {
  if (existsSync(portFile)) throw new Error(`A session is running in ${dir}: stop it first.`)
  mkdirSync(dir, { recursive: true })
  const log = openSync(join(dir, 'session.log'), 'w')
  const self = [process.execPath, fileURLToPath(import.meta.url), 'serve', ...rest]
  const headless = process.platform === 'linux' && !process.env.DISPLAY
  const [program, ...args] = headless
    ? ['xvfb-run', '-a', '-s', '-screen 0 1600x1000x24', ...self]
    : self
  const child = spawn(program, args, {
    cwd: root,
    detached: true,
    stdio: ['ignore', log, log],
  })
  child.unref()
  for (let tries = 0; !existsSync(portFile); tries++) {
    if (tries > 120 || child.exitCode !== null)
      throw new Error(`The browser didn't start, see ${join(dir, 'session.log')}`)
    await sleep(250)
  }
  await request('look', [])
}

function send() {
  if (!existsSync(portFile)) throw new Error('No session is running: use start.')
  const args = command === 'model-reply' ? [readFileSync(rest[0], 'utf8')] : rest
  return request(command, args)
}

async function request(name, args) {
  const response = await fetch(`http://127.0.0.1:${readFileSync(portFile, 'utf8')}/`, {
    method: 'POST',
    body: JSON.stringify({ name, args }),
  })
  console.log(await response.text())
  if (!response.ok) process.exitCode = 1
}

/** A few made-up sites, so an offline session has pages to search, open and read. */
function fakePage(host, path) {
  const url = new URL(path, `https://${host}`)
  const page = (title, body) =>
    `<!doctype html><meta charset="utf-8"><title>${title}</title><style>body{font:17px system-ui;margin:40px;max-width:640px}</style>${body}`
  const query = (url.searchParams.get('q') ?? url.searchParams.get('search') ?? '').replace(
    /[<>&"]/g,
    '',
  )
  if (query) {
    return page(
      `${query} - Search`,
      `<h1>Results for ${query}</h1><p><a href="https://en.wikipedia.org/wiki/Bread">Bread – Wikipedia</a></p><p><a href="https://recipes.example/sourdough">Easy sourdough recipe</a></p>`,
    )
  }
  if (host.endsWith('wikipedia.org') && path.length > 6) {
    return page(
      'Bread - Wikipedia',
      '<h1>Bread</h1><p>Bread is a staple food prepared from a dough of flour and water, usually by baking.</p><p>It is one of the oldest human-made foods, and was eaten at least 14,000 years ago.</p><p><a href="https://recipes.example/sourdough">Sourdough</a></p>',
    )
  }
  if (host === 'recipes.example') {
    return page(
      'Easy sourdough recipe',
      '<h1>Easy sourdough</h1><p>Mix 500 g flour, 350 g water, 100 g starter and 10 g salt. Rest 8 hours. Bake 40 minutes at 230 °C.</p>',
    )
  }
  return page(
    host.replace(/^www\./, ''),
    `<h1>${host.replace(/^www\./, '')}</h1><form action="/search"><input name="q" aria-label="Search"> <button>Search</button></form>`,
  )
}

function listen(server) {
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)))
}

/** The made-up web over http and https; returns the Chromium flags that send every host to it. */
async function offlineWeb() {
  const key = join(dir, 'key.pem')
  const cert = join(dir, 'cert.pem')
  execFileSync(
    'openssl',
    // prettier-ignore
    ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=offline', '-keyout', key, '-out', cert],
    { stdio: 'ignore' },
  )
  const answer = (request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    response.end(fakePage(request.headers.host.replace(/:\d+$/, ''), request.url))
  }
  const http = await listen(createServer(answer))
  const https = await listen(
    createSecureServer({ key: readFileSync(key), cert: readFileSync(cert) }, answer),
  )
  return [
    '--no-proxy-server',
    '--ignore-certificate-errors',
    `--host-resolver-rules=MAP *:80 127.0.0.1:${http},MAP *:443 127.0.0.1:${https}`,
  ]
}

/** Holds each model step of the fake CLI until someone answers it (model-next, model-reply). */
async function modelByHand() {
  const waiting = []
  let arrived = () => {}
  const introduced = new Set()
  const port = await listen(
    createServer((request, response) => {
      let raw = ''
      request.on('data', (chunk) => (raw += chunk))
      request.on('end', () => {
        const entry = { body: JSON.parse(raw), response }
        waiting.push(entry)
        // The user pressed Stop: nobody waits for this answer any more.
        response.on('close', () => {
          if (waiting.includes(entry)) waiting.splice(waiting.indexOf(entry), 1)
        })
        arrived()
      })
    }),
  )
  return {
    url: `http://127.0.0.1:${port}/`,
    async next() {
      for (let tries = 0; waiting.length === 0 && tries < 24; tries++) {
        await Promise.race([new Promise((done) => (arrived = done)), sleep(10_000)])
      }
      if (waiting.length === 0) return 'Nothing was asked yet.'
      const { system, tools, messages } = waiting[0].body
      // The instructions and tools are long: only shown when they are new.
      const key = system + tools.map((tool) => tool.name)
      const first = !introduced.has(key)
      introduced.add(key)
      return JSON.stringify(first ? { system, tools, messages } : { messages }, null, 1)
    },
    reply(content) {
      const entry = waiting.shift()
      if (!entry) throw new Error('No request is waiting.')
      entry.response.writeHead(200, { 'content-type': 'application/json' })
      entry.response.end(JSON.stringify({ content: JSON.parse(content) }))
      return 'Sent.'
    },
  }
}

async function serve() {
  const { _electron: electron } = await import('@playwright/test')
  const offline = rest.includes('--offline')
  const profile = join(dir, 'profile')
  rmSync(profile, { recursive: true, force: true })
  mkdirSync(profile, { recursive: true })
  // The welcome page is a different subject: start at the browser itself.
  writeFileSync(join(profile, 'welcome.json'), JSON.stringify({ done: true }))
  const model = offline ? await modelByHand() : null
  const app = await electron.launch({
    cwd: root,
    args: [
      '.',
      `--user-data-dir=${profile}`,
      ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      ...(offline ? await offlineWeb() : []),
    ],
    env: {
      ...process.env,
      ...(model && {
        CLAUDE_CLI_PATH: join(root, 'e2e/fixtures/fake-claude.mjs'),
        FAKE_CLAUDE_MODEL_URL: model.url,
        FAKE_CLAUDE_MODEL_ALL: '1',
      }),
    },
  })
  await app.firstWindow()
  // Web pages count as windows too, and the home page may come first.
  const chromeUi = () => app.windows().find((page) => page.url().startsWith('file:'))
  while (!chromeUi()) await sleep(50)
  const window = chromeUi()
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(1400, 900),
  )
  await window.getByRole('textbox', { name: 'Prompt' }).waitFor()

  let shot = 0
  /** The whole window as one picture: the browser's own UI with the web page drawn into it. */
  const look = async () => {
    await sleep(400)
    const ui = await window.screenshot({ scale: 'css' })
    const png = await app.evaluate(async ({ BrowserWindow, nativeImage }, base64) => {
      const image = nativeImage.createFromBuffer(Buffer.from(base64, 'base64'))
      const { width, height } = image.getSize()
      const pixels = image.toBitmap()
      for (const view of BrowserWindow.getAllWindows()[0].contentView.children) {
        const { x, y, width: w, height: h } = view.getBounds()
        if (!view.getVisible() || w === 0 || h === 0 || !view.webContents) continue
        const page = (await view.webContents.capturePage()).resize({ width: w, height: h })
        if (page.isEmpty()) continue
        const source = page.toBitmap()
        const columns = Math.min(w, width - x)
        for (let row = 0; row < Math.min(h, height - y); row++) {
          source.copy(pixels, ((y + row) * width + x) * 4, row * w * 4, (row * w + columns) * 4)
        }
      }
      return nativeImage.createFromBitmap(pixels, { width, height }).toPNG().toString('base64')
    }, ui.toString('base64'))
    const path = join(dir, `screen-${String(++shot).padStart(3, '0')}.png`)
    writeFileSync(path, Buffer.from(png, 'base64'))
    return path
  }

  /** Sends mouse input to the page view under the point; false if the browser's own UI is there. */
  const toPage = (x, y, dy) =>
    app.evaluate(
      ({ BrowserWindow }, point) => {
        for (const view of BrowserWindow.getAllWindows()[0].contentView.children) {
          const { x, y, width, height } = view.getBounds()
          const inside = point.x >= x && point.x < x + width && point.y >= y && point.y < y + height
          if (!view.getVisible() || !view.webContents || !inside) continue
          const at = { x: Math.round(point.x - x), y: Math.round(point.y - y) }
          if (point.dy !== null) {
            view.webContents.sendInputEvent({ type: 'mouseWheel', ...at, deltaY: -point.dy })
            return true
          }
          view.webContents.focus()
          for (const type of ['mouseDown', 'mouseUp']) {
            view.webContents.sendInputEvent({ type, ...at, button: 'left', clickCount: 1 })
          }
          return true
        }
        return false
      },
      { x, y, dy },
    )

  // Only this session's own: another one may have started in the same folder since.
  const forgetPort = () => {
    if (existsSync(portFile) && readFileSync(portFile, 'utf8') === String(port)) rmSync(portFile)
  }

  const commands = {
    look,
    type: async (...words) => {
      await window.keyboard.type(words.join(' '), { delay: 15 })
      return look()
    },
    press: async (key) => {
      await window.keyboard.press(key)
      return look()
    },
    click: async (x, y) => {
      if (!(await toPage(Number(x), Number(y), null)))
        await window.mouse.click(Number(x), Number(y))
      return look()
    },
    scroll: async (x, y, dy) => {
      if (!(await toPage(Number(x), Number(y), Number(dy)))) {
        await window.mouse.move(Number(x), Number(y))
        await window.mouse.wheel(0, Number(dy))
      }
      return look()
    },
    wait: async (seconds = '3') => {
      await sleep(Math.min(Number(seconds), 60) * 1000)
      return look()
    },
    'model-next': () => model?.next() ?? 'This session uses the real model.',
    'model-reply': (content) => model?.reply(content) ?? 'This session uses the real model.',
    stop: async () => {
      forgetPort()
      setTimeout(() => void app.close().finally(() => process.exit(0)), 100)
      return 'Stopped.'
    },
  }

  const port = await listen(
    createServer((request, response) => {
      let raw = ''
      request.on('data', (chunk) => (raw += chunk))
      request.on('end', async () => {
        try {
          const { name, args } = JSON.parse(raw)
          if (!Object.hasOwn(commands, name)) throw new Error(`Unknown command ${name}`)
          response.end(await commands[name](...args))
        } catch (error) {
          response.writeHead(400)
          response.end(error instanceof Error ? error.message : String(error))
        }
      })
    }),
  )
  app.on('close', () => {
    console.log(new Date().toISOString(), 'The browser closed.')
    forgetPort()
    process.exit(0)
  })
  writeFileSync(portFile, String(port))
}
