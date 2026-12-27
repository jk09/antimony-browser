import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import type { SpawnFn } from './bitwarden'
import { askWindowsHello, HELLO_SCRIPT, parseHello } from './hello'

function fakeSpawn(output: string | null, code = 0) {
  const spawn = vi.fn(() => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), kill: vi.fn() })
    if (output !== null) {
      queueMicrotask(() => {
        child.stdout.emit('data', Buffer.from(output))
        child.emit('close', code)
      })
    }
    return child
  })
  return spawn as typeof spawn & SpawnFn
}

it('only an explicit Verified from a script that succeeded counts', () => {
  expect(parseHello('Verified\r\n', 0)).toBe('verified')
  expect(parseHello('Verified', 1)).toBe('denied')
  for (const answer of ['Canceled', 'RetriesExhausted', 'DisabledByPolicy', 'DeviceBusy', '']) {
    expect(parseHello(answer, 0)).toBe('denied')
  }
  expect(parseHello('unavailable', 0)).toBe('unavailable')
})

it('runs the fixed script with Windows’ own PowerShell', async () => {
  const spawn = fakeSpawn('Verified\r\n')
  await expect(askWindowsHello({ spawn, env: { SystemRoot: '/win' } })).resolves.toBe('verified')
  const [file, args] = spawn.mock.calls[0] as unknown as [string, string[]]
  expect(file).toMatch(/^.win.System32.WindowsPowerShell.v1\.0.powershell\.exe$/)
  expect(Buffer.from(args.at(-1)!, 'base64').toString('utf16le')).toBe(HELLO_SCRIPT)
  // Windows allows 32,767 characters on a command line.
  expect(args.join(' ').length).toBeLessThan(30_000)
})

it('denies when nobody answers', async () => {
  await expect(askWindowsHello({ spawn: fakeSpawn(null), timeoutMs: 5 })).resolves.toBe('denied')
})
