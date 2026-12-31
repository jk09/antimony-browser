import { Fragment, useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { useDismiss } from '../../../app/renderer/useDismiss'
import type { RibbonFolder, RibbonItem } from '../shared/ribbon'

/** The commands of one folder. The focused one is marked; the pointer and the keys move the focus. */
export function FolderPopup({
  folder,
  byKeys,
  onPick,
  onStep,
  onClose,
  onDismiss,
}: {
  folder: RibbonFolder
  /** Opened with the keyboard: starts on the first item. */
  byKeys: boolean
  onPick: (item: RibbonItem) => void
  /** ← and →: the folder beside this one. */
  onStep: (step: 1 | -1) => void
  /** Escape or Tab. */
  onClose: () => void
  /** Something elsewhere was used, which has the keyboard now. */
  onDismiss: () => void
}) {
  const popup = useRef<HTMLDivElement>(null)
  useDismiss(popup, true, onDismiss, '.ribbon [aria-haspopup]')
  const items = () => Array.from(popup.current!.querySelectorAll('button'))
  useLayoutEffect(() => {
    popup.current?.scrollTo?.({ top: 0 })
    if (byKeys) items()[0]?.focus()
    else popup.current?.focus()
  }, [folder.name, byKeys])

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
      aria-label={folder.label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      {folder.items.map((item) => (
        <Fragment key={item.path.join('/')}>
          {item.separated && <hr />}
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            aria-disabled={!item.enabled}
            onPointerMove={(event) => event.currentTarget.focus()}
            onClick={() => item.enabled && onPick(item)}
          >
            {item.label}
            {item.accelerator && <kbd>{item.accelerator}</kbd>}
          </button>
        </Fragment>
      ))}
    </div>
  )
}
