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

it('zooms the page a step at a time and back to 100 %', () => {
  let factor = 1
  const contents = { getZoomFactor: () => factor, setZoomFactor: (to: number) => (factor = to) }
  const zoomed = pageBrowser({ contents: () => contents } as unknown as PageControls)
  expect(zoomed.zoom(1)).toBe(110)
  expect(zoomed.zoom(1)).toBe(125)
  expect(zoomed.zoom(-1)).toBe(110)
  expect(zoomed.zoom(0)).toBe(100)
})
