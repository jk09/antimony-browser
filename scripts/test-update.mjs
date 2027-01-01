// Installs an older Antimony on this Windows computer, lets it update itself to a newer one from a
// local server, and uninstalls it. For CI (release.yml, package.yml): it replaces an installed Antimony.
//   node scripts/test-update.mjs <folder of the older installer> <folder of the newer one>
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { extractFile } from '@electron/asar'
import { _electron as electron } from '@playwright/test'

const INSTALLER = 'Antimony-Setup.exe'
const [older, newer] = process.argv.slice(2).map((folder) => resolve(folder))
assert(process.platform === 'win32' && older && newer, 'Needs Windows and two folders')

const wanted = /^version: (.+)$/m.exec(readFileSync(join(newer, 'latest.yml'), 'utf8'))[1].trim()
// Where a one-click installer for the current user puts it.
const installed = join(process.env.LOCALAPPDATA, 'Programs', 'antimony-browser')
const exe = join(installed, 'Antimony.exe')

async function until(what, test, seconds) {
  const end = Date.now() + seconds * 1000
  while (Date.now() < end) {
    if (await test()) return console.log(`✓ ${what}`)
    await sleep(500)
  }
  throw new Error(`Timed out: ${what}`)
}
/** A file may be half written while the installer runs. */
const version = () => {
  try {
    return JSON.parse(extractFile(join(installed, 'resources', 'app.asar'), 'package.json')).version
  } catch {
    return null
  }
}
const running = () =>
  execFileSync('tasklist', ['/FI', 'IMAGENAME eq Antimony.exe'], { encoding: 'utf8' }).includes(
    'Antimony.exe',
  )
const uninstallEntry = (root) => {
  try {
    const key = `${root}\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall`
    const found = execFileSync('reg', ['query', key, '/s', '/f', 'Antimony', '/d'], {
      encoding: 'utf8',
    })
    return found.includes('DisplayName')
  } catch {
    return false
  }
}

const server = createServer((request, response) => {
  const file = join(newer, basename(new URL(request.url, 'http://localhost').pathname))
  console.log(`  ${request.method} ${request.url}`)
  if (!existsSync(file) || !statSync(file).isFile()) return response.writeHead(404).end()
  response.writeHead(200, { 'content-length': statSync(file).size })
  createReadStream(file).pipe(response)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))

execFileSync(join(older, INSTALLER), ['/S'], { stdio: 'inherit' })
await until('the older version is installed for the current user', () => version() === '0.0.1', 60)
assert(uninstallEntry('HKCU'), 'Windows settings list it for the current user')
assert(!uninstallEntry('HKLM'), 'Nothing is installed for all users')

// The feed it was built with: this repository's releases. The test's is the local server.
const feed = join(installed, 'resources', 'app-update.yml')
const built = readFileSync(feed, 'utf8')
assert.match(built, /provider: github/)
assert.match(built, /repo: antimony-browser/)
const cache = /^updaterCacheDirName: .+$/m.exec(built)[0]
writeFileSync(feed, `provider: generic\nurl: http://127.0.0.1:${server.address().port}\n${cache}\n`)

const app = await electron.launch({ executablePath: exe })
app.process().stdout.on('data', (data) => process.stdout.write(`  | ${data}`))
app.process().stderr.on('data', (data) => process.stdout.write(`  | ${data}`))
const chromeUi = () => app.windows().find((each) => each.url().includes('/renderer/index.html'))
await until('the browser starts', () => chromeUi() !== undefined, 60)
const button = (name) => chromeUi().getByRole('button', { name, exact: true })
await button(`Update to Antimony ${wanted}`).click({ timeout: 60_000 })
console.log('✓ the ribbon offers the update')
const restart = button(`Restart to update to Antimony ${wanted}`)
await restart.waitFor({ timeout: 120_000 })
console.log('✓ it is downloaded')
const closed = app.waitForEvent('close', { timeout: 60_000 })
// The browser goes away under the click.
await restart.click().catch(() => {})
await closed
console.log('✓ the browser closes')
await until(`${wanted} is installed`, () => version() === wanted, 120)
await until('the browser opens again', running, 60)

execFileSync('taskkill', ['/IM', 'Antimony.exe', '/F', '/T'])
await until('the browser is closed', () => !running(), 20)
execFileSync(join(installed, 'Uninstall Antimony.exe'), ['/currentuser', '/S'])
await until('it is uninstalled', () => !existsSync(exe), 60)
server.close()
// The uninstaller and Playwright may leave handles behind.
process.exit(0)
