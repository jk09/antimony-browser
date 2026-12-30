import { EventEmitter } from 'node:events'
import type { Session } from 'electron'
import { expect, it, vi } from 'vitest'

const app = new EventEmitter()
const session = {} as Session
const [first, chromeUi, later] = [{ session }, { session: {} }, { session }]
vi.mock('electron', () => ({ app, webContents: { getAllWebContents: () => [first, chromeUi] } }))

const { onWebPage } = await import('./web-pages')

it('names the web pages there are and those opened later, never the chrome UI', () => {
  const seen: unknown[] = []
  onWebPage(session, (page) => seen.push(page))
  expect(seen).toEqual([first])
  app.emit('web-contents-created', {}, later)
  app.emit('web-contents-created', {}, chromeUi)
  expect(seen).toHaveLength(2)
  expect(seen[1]).toBe(later)
})
