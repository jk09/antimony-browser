import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  nativeImage: {
    createFromBitmap: (bitmap: Buffer) => ({
      isEmpty: () => false,
      toDataURL: () => `png:${bitmap.subarray(0, 4).join()}`,
    }),
  },
}))

const { followIcon, imageType } = await import('./page-icon')

const png = Buffer.from('\x89PNG\r\n\x1a\n', 'latin1')

function setup(pixels: unknown, answer = () => new Response(png)) {
  let announce: (event: unknown, urls: string[]) => void = () => {}
  const fetched = vi.fn((_url: string, _init: RequestInit) => Promise.resolve(answer()))
  const contents = {
    on: (_name: string, listener: typeof announce) => (announce = listener),
    isDestroyed: () => false,
    getURL: () => 'https://a.example/deep/page?q',
    session: { fetch: fetched },
    executeJavaScriptInIsolatedWorld: (_world: number, [{ code }]: [{ code: string }]) =>
      Promise.resolve(code.includes('querySelectorAll') ? [] : pixels),
  }
  const onIcon = vi.fn()
  const { anotherPage, loaded } = followIcon(contents as never, onIcon)
  return {
    announce: (...urls: string[]) => announce({}, urls),
    fetched,
    onIcon,
    anotherPage,
    loaded,
  }
}

const red = Array.from({ length: 32 * 32 }, () => [255, 0, 0, 128]).flat()

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
const settle = () => vi.advanceTimersByTimeAsync(1000)

describe('followIcon', () => {
  it('reports the icon once per page, fetched without cookies', async () => {
    const page = setup(red)
    page.announce('https://a.example/1.png')
    page.announce('https://a.example/2.png')
    await settle()
    page.announce('https://a.example/3.png')
    await settle()
    expect(page.fetched.mock.calls.map(([url]) => url)).toEqual(['https://a.example/2.png'])
    expect(page.fetched.mock.calls[0]![1]).toMatchObject({ credentials: 'omit' })
    // Premultiplied, blue first.
    expect(page.onIcon.mock.calls).toEqual([['png:0,0,128,128']])
    page.anotherPage()
    page.announce('https://b.example/1.png')
    await settle()
    expect(page.onIcon).toHaveBeenCalledTimes(2)
  })

  it('looks where sites keep an icon they do not name, only once the page has loaded', async () => {
    const page = setup(red)
    page.loaded()
    await settle()
    expect(page.fetched.mock.calls[0]![0]).toBe('https://a.example/favicon.ico')
    page.loaded()
    page.announce('https://a.example/late.png')
    await settle()
    expect(page.fetched).toHaveBeenCalledOnce()
  })

  it('takes an icon named later when there is none in the usual place', async () => {
    const answers = [new Response(null, { status: 404 }), new Response(png)]
    const page = setup(red, () => answers.shift()!)
    page.loaded()
    await settle()
    page.loaded()
    await settle()
    expect(page.fetched).toHaveBeenCalledOnce()
    page.announce('https://a.example/late.png')
    await settle()
    expect(page.onIcon).toHaveBeenCalledOnce()
  })

  it('reports nothing for a page left meanwhile', async () => {
    const page = setup(red)
    page.announce('https://a.example/1.png')
    page.anotherPage()
    await settle()
    expect(page.fetched).not.toHaveBeenCalled()
    expect(page.onIcon).not.toHaveBeenCalled()
  })

  it('takes only web images of a sane size, and only pixels from the page', async () => {
    const odd = setup(red)
    odd.announce('file:///etc/passwd', 'chrome://favicon/')
    await settle()
    expect(odd.fetched).not.toHaveBeenCalled()
    for (const page of [
      setup(red, () => new Response('<!doctype html>')),
      setup(red, () => new Response(Buffer.concat([png, Buffer.alloc(600 * 1024)]))),
      setup(red, () => new Response(png, { status: 404 })),
      setup('data:image/png;base64,abc'),
      setup([1, 2, 3]),
    ]) {
      page.announce('https://a.example/icon')
      await settle()
      expect(page.fetched).toHaveBeenCalled()
      expect(page.onIcon).not.toHaveBeenCalled()
    }
  })
})

it('knows an image by its first bytes, only an SVG by its declared type', () => {
  expect(imageType(png, 'text/html')).toBe('image/png')
  expect(imageType(Buffer.from([0, 0, 1, 0, 1, 0]), '')).toBe('image/x-icon')
  expect(imageType(Buffer.from('<svg/>'), 'image/svg+xml; charset=utf-8')).toBe('image/svg+xml')
  expect(imageType(Buffer.from('<svg/>'), 'text/html')).toBeNull()
})
