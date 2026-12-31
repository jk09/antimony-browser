// Scripts for reading and drawing a page's icon in the page. Each is self-contained: it is sent as
// source, so it can't use anything from outside its own body.

/** The pixels along each side of an icon as it is kept. */
export const ICON_SIZE = 32

/**
 * The addresses of the icons the page names in its head, best first: vector ones, then the
 * smallest that is large enough, then smaller ones, then the picture meant for a phone's home screen.
 */
export function iconCandidates({ size }: { size: number }): string[] {
  const links = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel][href]'))
  const ranked = links.flatMap((link) => {
    const rel = link.rel.toLowerCase().split(/\s+/)
    const touch = rel.some((word) => word.startsWith('apple-touch-icon'))
    if (!touch && !rel.includes('icon')) return []
    // One for the other colour scheme, say.
    if (link.media && !matchMedia(link.media).matches) return []
    const vector = link.type === 'image/svg+xml' || /\.svg($|[?#])/i.test(link.href)
    const sizes = (link.getAttribute('sizes') ?? '')
      .split(/\s+/)
      .map((value) => parseInt(value, 10) || 0)
    const enough = sizes.filter((value) => value >= size)
    let rank = 5000
    if (touch) rank = 20_000
    else if (vector) rank = 0
    else if (enough.length > 0) rank = Math.min(...enough)
    else if (Math.max(...sizes) > 0) rank = 10_000 - Math.max(...sizes)
    return [{ url: link.href, rank }]
  })
  return ranked.sort((a, b) => a.rank - b.rank).map(({ url }) => url)
}

/**
 * Draws an image file into a square and returns its pixels (RGBA), or null when it can't be read
 * or shows nothing. A see-through icon that is nearly white gets a dark ground, or it would
 * disappear on the light one it is shown on.
 */
export async function drawIcon({
  url,
  type,
  data,
  size,
}: {
  url: string
  type: string
  /** Base64. */
  data: string
  size: number
}): Promise<number[] | null> {
  try {
    let source: ImageBitmap | HTMLImageElement
    if (type === 'image/svg+xml') {
      // Scripts in it don't run and it loads nothing, as in any <img>.
      const load = async (src: string) => {
        const image = new Image(size, size)
        image.src = src
        await image.decode()
        return image
      }
      // The page's policy may allow images from its own site only.
      source = await load(`data:${type};base64,${data}`).catch(() => load(url))
    } else {
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
      source = await createImageBitmap(new Blob([bytes], { type }))
    }
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const context = canvas.getContext('2d')
    if (!context) return null
    const width = ('naturalWidth' in source ? source.naturalWidth : source.width) || size
    const height = ('naturalHeight' in source ? source.naturalHeight : source.height) || size
    const scale = size / Math.max(width, height)
    context.imageSmoothingQuality = 'high'
    context.drawImage(
      source,
      (size - width * scale) / 2,
      (size - height * scale) / 2,
      width * scale,
      height * scale,
    )
    const read = () => context.getImageData(0, 0, size, size).data
    const pixels = read()
    let shown = 0
    let light = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3]! < 128) continue
      shown++
      if (Math.min(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) > 215) light++
    }
    if (shown === 0) return null
    if (shown < (size * size * 3) / 4 && light > shown * 0.9) {
      context.globalCompositeOperation = 'destination-over'
      context.fillStyle = '#3c4043'
      context.fillRect(0, 0, size, size)
      return Array.from(read())
    }
    return Array.from(pixels)
  } catch {
    return null
  }
}

/** JavaScript that calls `script` with `args` (both must be self-contained / JSON). */
export function scriptSource<A>(script: (args: A) => unknown, args: A): string {
  return `(${script.toString()})(${JSON.stringify(args)})`
}
