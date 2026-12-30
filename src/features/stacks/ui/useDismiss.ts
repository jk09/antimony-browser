import { useEffect, useRef, type RefObject } from 'react'

/**
 * Closes a popup like a menu: when anything outside it is clicked or focused, or the web page takes
 * the keyboard. `opener`: a selector for the button that toggles it, whose click closes it itself.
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
    const close = () => dismiss.current()
    const elsewhere = (event: Event) => {
      const target = event.target
      if (!(target instanceof Element) || popup.current?.contains(target)) return
      if (!target.closest(opener)) close()
    }
    document.addEventListener('pointerdown', elsewhere)
    document.addEventListener('focusin', elsewhere)
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('pointerdown', elsewhere)
      document.removeEventListener('focusin', elsewhere)
      window.removeEventListener('blur', close)
    }
  }, [popup, open, opener])
}
