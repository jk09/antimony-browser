import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { useDismiss } from '../../../app/renderer/useDismiss'

interface MenuPopupProps {
  label: string
  /** Opened with the keyboard: starts on the first item. */
  byKeys: boolean
  /** ← and →: what the button beside this one opens. */
  onStep: (step: 1 | -1) => void
  /** Escape or Tab. */
  onClose: () => void
  /** Something elsewhere was used, which has the keyboard now. */
  onDismiss: () => void
  /** Its buttons are the items. */
  children: ReactNode
}

/**
 * What a ribbon button opens. It stays mounted from one to the next: unmounting would take the focus
 * from its view, which closes it. The focused item is marked; the pointer and the keys move the focus.
 */
export function MenuPopup({ label, byKeys, onStep, onClose, onDismiss, children }: MenuPopupProps) {
  const popup = useRef<HTMLDivElement>(null)
  useDismiss(popup, true, onDismiss, '.ribbon [aria-haspopup]')
  const items = () => Array.from(popup.current!.querySelectorAll('button'))
  useLayoutEffect(() => {
    popup.current?.scrollTo?.({ top: 0 })
    if (byKeys) items()[0]?.focus()
    else popup.current?.focus()
  }, [label, byKeys])

  const onKeyDown = (event: KeyboardEvent) => {
    const all = items()
    const at = all.indexOf(popup.current!.ownerDocument.activeElement as HTMLButtonElement)
    const act: Record<string, () => void> = {
      ArrowDown: () => all[(at + 1) % all.length]?.focus(),
      ArrowUp: () => all.at(at <= 0 ? -1 : at - 1)?.focus(),
      Home: () => all[0]?.focus(),
      End: () => all.at(-1)?.focus(),
      ArrowRight: () => onStep(1),
      ArrowLeft: () => onStep(-1),
      Escape: onClose,
      Tab: onClose,
    }
    if (!act[event.key]) return
    event.preventDefault()
    event.stopPropagation()
    act[event.key]!()
  }

  return (
    <div
      ref={popup}
      className="menu-popup"
      role="menu"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  )
}
