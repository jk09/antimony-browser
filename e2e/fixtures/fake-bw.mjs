#!/usr/bin/env node
// A stand-in for the Bitwarden CLI (BW_PATH) in tests. The vault is the JSON file FAKE_BW_VAULT;
// the master password is "master" and the session key "session-key". FAKE_BW_LOG gets every
// command's arguments, so tests can check no secret is among them.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'

const args = process.argv.slice(2)
const vault = process.env.FAKE_BW_VAULT
if (process.env.FAKE_BW_LOG) appendFileSync(process.env.FAKE_BW_LOG, `${JSON.stringify(args)}\n`)

const fail = (message) => {
  process.stderr.write(`${message}\n`)
  process.exit(1)
}
const items = () => JSON.parse(readFileSync(vault, 'utf8'))
const stdin = () => JSON.parse(Buffer.from(readFileSync(0, 'utf8'), 'base64').toString('utf8'))
const print = (value) => process.stdout.write(JSON.stringify(value))

const [command, object, id] = args
if (command === 'status') {
  print({ status: 'locked', userEmail: 'me@example.com' })
} else if (command === 'unlock') {
  const variable = args[args.indexOf('--passwordenv') + 1]
  if (process.env[variable] !== 'master') fail('Invalid master password.')
  process.stdout.write('session-key')
} else if (command !== 'lock') {
  if (process.env.BW_SESSION !== 'session-key') fail('Vault is locked.')
  if (command === 'list') print(items())
  if (command === 'get') print(items().find((item) => item.id === id) ?? fail('Not found.'))
  if (command === 'create') {
    const created = { ...stdin(), object: 'item', id: `new-${items().length}` }
    writeFileSync(vault, JSON.stringify([...items(), created]))
    print(created)
  }
  if (command === 'edit') {
    const changed = stdin()
    writeFileSync(vault, JSON.stringify(items().map((item) => (item.id === id ? changed : item))))
    print(changed)
  }
}
void object
