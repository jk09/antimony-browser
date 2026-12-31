import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import type { KeyboardEvent } from 'react'
import { useDismiss } from '../../../app/renderer/useDismiss'

const GAP = 4
const MARGIN = 8
const MAX_HEIGHT = 380

/**
 * Where a popup opened by `button` goes: above or below it, where there is more room, and never
 * wider than the prompt's card, because the web page's view covers what is drawn beside the panel.
 */
export function placePopup(
  button: HTMLElement,
  width: number,
  align: 'left' | 'right',
): CSSProperties {
  const from = button.getBoundingClientRect()
  const card = (button.closest('.prompt-card') ?? button).getBoundingClientRect()
  const above = from.top - GAP - MARGIN
  const below = window.innerHeight - from.bottom - GAP - MARGIN
  return {
    width: Math.min(width, card.width),
    ...(align === 'left' ? { left: card.left } : { right: window.innerWidth - card.right }),
    ...(above >= below
      ? { bottom: window.innerHeight - from.top + GAP, maxHeight: Math.min(above, MAX_HEIGHT) }
      : { top: from.bottom + GAP, maxHeight: Math.min(below, MAX_HEIGHT) }),
  }
}

/** A popup of the prompt's row. It takes the keyboard; ↑ ↓ walk its buttons and fields. */
export function PromptPopup({
  label,
  role,
  place,
  onClose,
  children,
}: {
  label: string
  role: 'menu' | 'dialog'
  place: CSSProperties
  /** `back`: the keyboard goes back to the prompt (Escape, Tab), not to what was clicked. */
  onClose: (back: boolean) => void
  children: ReactNode
}) {
  const popup = useRef<HTMLDivElement>(null)
  useDismiss(popup, true, () => onClose(false), '.prompt-card [aria-haspopup]')
  const items = () => Array.from(popup.current!.querySelectorAll<HTMLElement>('button, input'))

  useLayoutEffect(() => {
    const chosen = popup.current!.querySelector<HTMLElement>('[aria-checked="true"]')
    ;(chosen ?? items()[0])?.focus()
  }, [])
  // It was placed for the window's size when it opened.
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    const onResize = () => close.current(false)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const onKeyDown = (event: KeyboardEvent) => {
    const all = items()
    const at = all.indexOf(document.activeElement as HTMLElement)
    const act: Record<string, () => void> = {
      ArrowDown: () => all[(at + 1) % all.length]?.focus(),
      ArrowUp: () => all.at(at <= 0 ? -1 : at - 1)?.focus(),
      Escape: () => onClose(true),
      Tab: () => onClose(true),
    }
    // Ctrl+Tab opens the overview of all tabs.
    if (!act[event.key] || event.ctrlKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    act[event.key]!()
  }

  return (
    <div
      ref={popup}
      className="prompt-popup"
      role={role}
      aria-label={label}
      style={place}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  )
}
