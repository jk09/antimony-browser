import { useEffect, useLayoutEffect, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { SEARCH_POPUP } from '../ipc'

/** Room around the content for its shadow; the padding of `.page-overlay body`. */
const SHADOW = { top: 6, side: 24, bottom: 28 }
/** The least space to the window's edges. */
const EDGE = 6

/** Gives the overlay's document the looks of this one, theme included. */
async function copyLooks(from: Document, to: Document): Promise<void> {
  const root = to.documentElement
  root.lang = from.documentElement.lang
  root.style.cssText = from.documentElement.style.cssText
  root.classList.add('page-overlay')
  await Promise.all(
    Array.from(from.querySelectorAll('style, link[rel="stylesheet"]'), (source) => {
      const copy = to.importNode(source, true)
      if (!(source instanceof HTMLLinkElement)) return to.head.append(copy)
      ;(copy as HTMLLinkElement).href = source.href
      return new Promise((resolve) => {
        copy.addEventListener('load', resolve)
        copy.addEventListener('error', resolve)
        to.head.append(copy)
      })
    }),
  )
}

/**
 * Draws its children over the web page, below `opener`. The page lies over the chrome UI, so they are
 * rendered into the document of a view of their own, which main puts on top (`main/search-popup.ts`).
 */
export function PageOverlay({
  opener,
  width,
  children,
}: {
  opener: RefObject<HTMLElement | null>
  width: number
  children: ReactNode
}) {
  const [view, setView] = useState<Window | null>(null)
  useEffect(() => {
    const opened = window.open('about:blank', SEARCH_POPUP)
    if (!opened) return console.error('Could not open a view over the page')
    let closed = false
    void copyLooks(document, opened.document).then(() => {
      if (!closed) setView(opened)
    })
    return () => {
      closed = true
      opened.close()
    }
  }, [])

  useLayoutEffect(() => {
    if (!view) return
    const { body, documentElement } = view.document
    const place = () => {
      const from = opener.current?.getBoundingClientRect()
      const content = body.firstElementChild
      if (!from || !content) return
      const left = Math.max(SHADOW.side, Math.min(from.left, window.innerWidth - width - EDGE))
      const top = from.bottom + EDGE
      documentElement.style.setProperty('--overlay-width', `${width}px`)
      documentElement.style.setProperty(
        '--overlay-height',
        `${Math.max(0, window.innerHeight - top - EDGE)}px`,
      )
      window.antimony.stacks
        .placeSearch({
          x: left - SHADOW.side,
          y: Math.max(0, top - SHADOW.top),
          width: width + 2 * SHADOW.side,
          height: content.getBoundingClientRect().height + SHADOW.top + SHADOW.bottom,
        })
        .catch((reason: unknown) => console.error(reason))
    }
    place()
    // Its content sets its height.
    const changes = new MutationObserver(place)
    changes.observe(body, { childList: true, subtree: true, characterData: true })
    window.addEventListener('resize', place)
    return () => {
      changes.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [view, opener, width])

  return view && createPortal(children, view.document.body)
}
