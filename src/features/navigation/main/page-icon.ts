import { nativeImage, type WebContents } from 'electron'
import { isWebUrl } from '../shared/to-url'
import { drawIcon, ICON_SIZE, iconCandidates, scriptSource } from '../shared/icon-scripts'

/** Isolated world for the icon scripts: the page neither sees nor changes them. */
const WORLD_ID = 1007
const MAX_BYTES = 512 * 1024
/** Icons tried before giving up: those a page names can all be missing. */
const MAX_TRIES = 4
const TIMEOUT_MS = 10_000
/** Scripts often change the icon right after the first one is announced. */
const SETTLE_MS = 300

/** The type of an image file by its first bytes (servers often name a wrong one), or null. */
export function imageType(bytes: Uint8Array, declared: string): string | null {
  const text = String.fromCharCode(...bytes.subarray(0, 12))
  if (text.startsWith('\x89PNG')) return 'image/png'
  if (text.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (text.startsWith('GIF8')) return 'image/gif'
  if (text.startsWith('\0\0\x01\0')) return 'image/x-icon'
  if (text.startsWith('RIFF') && text.endsWith('WEBP')) return 'image/webp'
  return /^image\/svg\+xml\b/i.test(declared) ? 'image/svg+xml' : null
}

/** The file at `url`, without cookies; null when it isn't an image or is too large. */
async function download(
  contents: WebContents,
  url: string,
): Promise<{ type: string; data: string } | null> {
  const inline = /^data:image\//i.test(url)
  if (!inline && !/^https?:/i.test(url)) return null
  const init = { credentials: 'omit' as const, signal: AbortSignal.timeout(TIMEOUT_MS) }
  const response = await (inline ? fetch(url) : contents.session.fetch(url, init))
  if (!response.ok || !response.body) return null
  const chunks: Uint8Array[] = []
  let length = 0
  const reader = response.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.length
    if (length > MAX_BYTES) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = Buffer.concat(chunks)
  const type = imageType(bytes, response.headers.get('content-type') ?? '')
  return type === null ? null : { type, data: bytes.toString('base64') }
}

/** The PNG of pixels a page's process returned, which may be anything; null unless they fit. */
function toPng(pixels: unknown): string | null {
  if (!Array.isArray(pixels) || pixels.length !== ICON_SIZE * ICON_SIZE * 4) return null
  const rgba = Uint8Array.from(pixels as number[])
  const bgra = Buffer.alloc(rgba.length)
  for (let i = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3]!
    // Electron's bitmaps are premultiplied, blue first.
    bgra[i] = Math.round((rgba[i + 2]! * alpha) / 255)
    bgra[i + 1] = Math.round((rgba[i + 1]! * alpha) / 255)
    bgra[i + 2] = Math.round((rgba[i]! * alpha) / 255)
    bgra[i + 3] = alpha
  }
  const image = nativeImage.createFromBitmap(bgra, { width: ICON_SIZE, height: ICON_SIZE })
  return image.isEmpty() ? null : image.toDataURL()
}

async function readIcon(
  contents: WebContents,
  announced: string[],
  stale: () => boolean,
): Promise<string | null> {
  const run = (code: string): Promise<unknown> =>
    contents.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code }])
  const named = await run(scriptSource(iconCandidates, { size: ICON_SIZE }))
  const urls = [...(Array.isArray(named) ? named : []), ...announced]
  const wanted = [...new Set(urls)].filter((url): url is string => typeof url === 'string')
  for (const url of wanted.slice(0, MAX_TRIES)) {
    if (stale()) return null
    const file = await download(contents, url).catch(() => null)
    if (stale()) return null
    // Decoded in the page's own sandboxed process: an image can be made to break its decoder.
    const pixels = file && (await run(scriptSource(drawIcon, { ...file, url, size: ICON_SIZE })))
    const png = toPng(pixels)
    if (png) return png
  }
  return null
}

/**
 * Calls `onIcon` with a page's icon (a small PNG as a `data:` URL) once per loaded page: sites
 * that keep changing theirs, to count messages say, would otherwise change it all the time.
 * Returns what to call when another page commits and when it has loaded.
 */
export function followIcon(contents: WebContents, onIcon: (image: string) => void) {
  let page = 0
  /** The icon addresses Chromium told of last; null before the first ones for this page. */
  let announced: string[] | null = null
  let guessed = false
  const announce = (urls: string[]) => {
    const first = announced === null
    announced = urls
    if (!first) return
    const asked = page
    const stale = () => page !== asked || contents.isDestroyed()
    setTimeout(() => {
      if (stale()) return
      readIcon(contents, announced ?? [], stale).then(
        (image) => {
          if (stale()) return
          if (image) onIcon(image)
          // Scripts may still name one that can be read.
          else announced = null
        },
        // The page went away meanwhile.
        () => {},
      )
    }, SETTLE_MS)
  }
  contents.on('page-favicon-updated', (_event, urls: string[]) => announce(urls))
  return {
    anotherPage: () => {
      page++
      announced = null
      guessed = false
    },
    loaded: () => {
      const url = contents.getURL()
      // Chromium says nothing of a page that names no icon.
      if (announced !== null || guessed || !isWebUrl(url)) return
      guessed = true
      announce([new URL('/favicon.ico', url).href])
    },
  }
}
