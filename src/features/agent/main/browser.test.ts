import { beforeEach, expect, it, vi } from 'vitest'
import type { PageControls } from '../../navigation/main'

const filledPassword = vi.hoisted(() => vi.fn())
vi.mock('../../passwords/main', () => ({ filledPassword }))
const { pageBrowser } = await import('./browser')

const image = {
  getSize: () => ({ width: 100, height: 100 }),
  resize: () => image,
  toJPEG: () => Buffer.from('jpeg'),
}
const capturePage = vi.fn(async () => image)
const browser = pageBrowser({ contents: () => ({ capturePage }) } as unknown as PageControls)

beforeEach(() => capturePage.mockClear())

it('takes no screenshot while a filled password shows as text', async () => {
  filledPassword.mockResolvedValueOnce({ held: true, shown: true })
  await expect(browser.capture()).rejects.toThrow('Refused')
  expect(capturePage).not.toHaveBeenCalled()
  filledPassword.mockResolvedValueOnce({ held: true, shown: false })
  await expect(browser.capture()).resolves.toMatchObject({
    data: Buffer.from('jpeg').toString('base64'),
  })
})

it('zooms through the page controls and tells the result in percent', () => {
  const zoom = vi.fn()
  const page = { zoom, state: () => ({ zoom: 1.1 }) } as unknown as PageControls
  expect(pageBrowser(page).zoom(1)).toBe(110)
  expect(zoom).toHaveBeenCalledWith(1)
})
