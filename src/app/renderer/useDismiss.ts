import { useEffect, useRef, type RefObject } from 'react'

/** How far apart a press in one view of the window and the other's loss of the keyboard may be. */
const HANDOVER_MS = 100

/**
 * Closes a popup like a menu: when anything outside it is clicked or focused, or the web page takes
 * the keyboard. The popup may be drawn in a view of its own (`PageOverlay`). `opener`: a selector for
 * the button that toggles it, whose click closes it itself.
 */
export function useDismiss(
  popup: RefObject<HTMLElement | null>,
  open: boolean,
  onDismiss: () => void,
  opener: string,
) {
  const dismiss = useRef(onDismiss)
  useEffect(() => {
    dismiss.current = onDismiss
  })
  useEffect(() => {
    if (!open) return
    const own = popup.current?.ownerDocument.defaultView ?? window
    const close = () => dismiss.current()
    /** When the button was last pressed. */
    let pressed = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const elsewhere = (event: Event) => {
      // Not `instanceof Element`: another view has its own.
      const target = event.target as Partial<Element> | null
      if (!target?.closest || popup.current?.contains(target as Element)) return
      if (!target.closest(opener)) return close()
      if (event.type !== 'pointerdown') return
      pressed = Date.now()
      clearTimeout(timer)
    }
    const onBlur = () => {
      if (own === window) return close()
      // The keyboard left the popup's view: for its button, which closes it itself, or elsewhere.
      // The press and the loss come from two views, in either order.
      if (Date.now() - pressed > HANDOVER_MS) timer = setTimeout(close, HANDOVER_MS)
    }
    const documents = new Set([document, own.document])
    for (const each of documents) {
      each.addEventListener('pointerdown', elsewhere)
      each.addEventListener('focusin', elsewhere)
    }
    own.addEventListener('blur', onBlur)
    return () => {
      clearTimeout(timer)
      for (const each of documents) {
        each.removeEventListener('pointerdown', elsewhere)
        each.removeEventListener('focusin', elsewhere)
      }
      own.removeEventListener('blur', onBlur)
    }
  }, [popup, open, opener])
}
