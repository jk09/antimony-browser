import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { PageOverlay } from '../../../app/renderer/PageOverlay'
import { useDismiss } from '../../../app/renderer/useDismiss'
import { MENU_POPUP, type MenuEntry } from '../ipc'

const POPUP_WIDTH = 300

const report = (reason: unknown) => console.error(reason)

/** The items of one menu. The focused one is marked; the pointer and the keys move the focus. */
function MenuPopup({
  menu,
  byKeys,
  onPick,
  onStep,
  onClose,
  onDismiss,
}: {
  menu: MenuEntry
  /** Opened with the keyboard: starts on the first item. */
  byKeys: boolean
  onPick: (item: MenuEntry) => void
  /** ← and →: the menu beside this one. */
  onStep: (step: 1 | -1) => void
  /** Escape or Tab. */
  onClose: () => void
  /** Something elsewhere was used, which has the keyboard now. */
  onDismiss: () => void
}) {
  const popup = useRef<HTMLDivElement>(null)
  useDismiss(popup, true, onDismiss, '.menu-bar button')
  const items = () => Array.from(popup.current!.querySelectorAll('button'))
  useLayoutEffect(() => {
    popup.current?.scrollTo?.({ top: 0 })
    if (byKeys) items()[0]?.focus()
    else popup.current?.focus()
  }, [menu.name, byKeys])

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
      aria-label={menu.label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      {menu.children?.map((item) => (
        <Fragment key={item.name}>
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

/**
 * The application menu as a bar on the top edge of the window, always visible (ADR 0045). Alt does
 * nothing here: it belongs to shortcuts such as Alt+→. macOS has its own menu bar, so none there.
 */
export function MenuBar() {
  const api = window.antimony.menu
  const [menus, setMenus] = useState<MenuEntry[]>([])
  const [open, setOpen] = useState<{ index: number; byKeys: boolean } | null>(null)
  /** The button with the bar's tab stop. */
  const [stop, setStop] = useState(0)
  const bar = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  /** What had the keyboard in the chrome UI before the bar did. */
  const cameFrom: RefObject<Element | null> = useRef(null)
  const mac = /Mac/.test(navigator.userAgent)

  const load = useCallback(() => void api.items().then(setMenus).catch(report), [api])
  useEffect(() => {
    if (!mac) load()
  }, [mac, load])

  if (mac) return null
  const current = open && menus[open.index]

  const opening = () => {
    if (open) return
    load()
    void api.barOpening().catch(report)
  }
  const show = (index: number, byKeys: boolean) => {
    setStop(index)
    setOpen({ index, byKeys })
  }
  const close = () => {
    setOpen(null)
    // The bar was used with the keys: back to where they came from.
    if (bar.current?.contains(document.activeElement) && cameFrom.current instanceof HTMLElement) {
      cameFrom.current.focus()
    }
  }
  const beside = (index: number, step: number) => (index + step + menus.length) % menus.length

  const onBarKeyDown = (event: KeyboardEvent, index: number) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (step !== undefined) {
      event.preventDefault()
      const next = beside(index, step)
      setStop(next)
      bar.current?.querySelectorAll('button')[next]?.focus()
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      opening()
      show(index, true)
    }
  }

  return (
    <div
      ref={bar}
      className="menu-bar"
      role="menubar"
      aria-label="Menu bar"
      onFocus={(event) => {
        if (!bar.current?.contains(event.relatedTarget)) cameFrom.current = event.relatedTarget
      }}
    >
      {menus.map((menu, index) => (
        <button
          key={menu.name}
          ref={open?.index === index ? opener : undefined}
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={open?.index === index}
          tabIndex={index === stop ? 0 : -1}
          onPointerDown={opening}
          // The text field in use keeps the focus, so Edit's items act on it.
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            // No press before it: Enter or Space.
            const byKeys = event.detail === 0
            if (open?.index === index) {
              close()
              void api.barLeave().catch(report)
              return
            }
            if (byKeys) opening()
            show(index, byKeys)
          }}
          onPointerEnter={() => open && open.index !== index && show(index, false)}
          onKeyDown={(event) => onBarKeyDown(event, index)}
        >
          {menu.label}
        </button>
      ))}
      {open && current && (
        <PageOverlay name={MENU_POPUP} place={api.barPlace} opener={opener} width={POPUP_WIDTH}>
          <MenuPopup
            menu={current}
            byKeys={open.byKeys}
            onPick={(item) => {
              close()
              api
                .barPick([current.name, item.name])
                .then((result) => !result.ok && report(result.error))
                .catch(report)
            }}
            onStep={(step) => show(beside(open.index, step), true)}
            onClose={() => {
              close()
              void api.barLeave().catch(report)
            }}
            onDismiss={() => setOpen(null)}
          />
        </PageOverlay>
      )}
    </div>
  )
}
