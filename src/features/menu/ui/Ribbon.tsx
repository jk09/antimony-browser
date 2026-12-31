import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { PageOverlay } from '../../../app/renderer/PageOverlay'
import { MENU_POPUP, type MenuEntry } from '../ipc'
import { findItem, ICON_ITEMS, ribbonFolders } from '../shared/ribbon'
import { FolderPopup } from './FolderPopup'
import { chevron, folderIcons, icons } from './icons'

const POPUP_WIDTH = 300

const report = (reason: unknown) => console.error(reason)

/** What a bridge tells of this window's page: its state now, then every change. */
function usePageState<T>(
  load: () => Promise<T>,
  subscribe: (listener: (state: T) => void) => () => void,
): T | null {
  const [state, setState] = useState<T | null>(null)
  useEffect(() => {
    const unsubscribe = subscribe(setState)
    // A change that arrived meanwhile is newer.
    load()
      .then((first) => setState((current) => current ?? first))
      .catch(report)
    return unsubscribe
  }, [load, subscribe])
  return state
}

interface IconButton {
  name: string
  label: string
  /** Its shortcut, for the hint. */
  keys?: string | undefined
  show: ReactNode
  disabled?: boolean
  pressed?: boolean
  /** Runs this menu item, which says itself what gets the keyboard… */
  path?: string[] | undefined
  /** …or does this and leaves the keyboard where it was. */
  run?: () => Promise<void>
}

/**
 * The ribbon on the top edge of every window (ADR 0047): icons for what acts at once on the page
 * (back, reload, zoom, viewer mode) and folder buttons for the rest of the application menu. Alt does
 * nothing here: it belongs to shortcuts such as Alt+→. macOS keeps its own menu bar, so no folders there.
 */
export function Ribbon() {
  const { menu: api, navigation, viewer } = window.antimony
  const page = usePageState(navigation.state, navigation.onStateChanged)
  const viewerMode = usePageState(viewer.state, viewer.onStateChanged)?.mode ?? 'none'
  const [menus, setMenus] = useState<MenuEntry[]>([])
  const [open, setOpen] = useState<{ index: number; byKeys: boolean } | null>(null)
  /** The button with the ribbon's tab stop. */
  const [stop, setStop] = useState('back')
  const ribbon = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  /** What had the keyboard in the chrome UI before the ribbon did. */
  const cameFrom: RefObject<Element | null> = useRef(null)
  const mac = /Mac/.test(navigator.userAgent)

  const load = useCallback(() => void api.items().then(setMenus).catch(report), [api])
  useEffect(load, [load])

  const folders = mac ? [] : ribbonFolders(menus)
  const current = open && folders[open.index]

  const pressed = () => {
    if (!open) void api.barOpening().catch(report)
  }
  const show = (index: number, byKeys: boolean) => {
    setStop(folders[index]!.name)
    setOpen({ index, byKeys })
  }
  const close = () => {
    setOpen(null)
    // The ribbon was used with the keys: back to where they came from.
    if (
      ribbon.current?.contains(document.activeElement) &&
      cameFrom.current instanceof HTMLElement
    ) {
      cameFrom.current.focus()
    }
  }
  const leave = () => void api.barLeave().catch(report)
  const pick = (path: string[]) =>
    void api
      .barPick(path)
      .then((result) => !result.ok && report(result.error))
      .catch(report)
  const beside = (index: number, step: number) => (index + step + folders.length) % folders.length

  const onKeyDown = (event: KeyboardEvent) => {
    const buttons = Array.from(ribbon.current!.querySelectorAll('button'))
    const at = buttons.indexOf(event.target as HTMLButtonElement)
    const next = {
      ArrowRight: (at + 1) % buttons.length,
      ArrowLeft: (at - 1 + buttons.length) % buttons.length,
      Home: 0,
      End: buttons.length - 1,
    }[event.key]
    if (at < 0 || next === undefined) return
    event.preventDefault()
    setStop(buttons[next]!.name)
    buttons[next]!.focus()
  }
  /** What every button has. The text field in use keeps the focus, so Edit's items act on it. */
  const common = (name: string) => ({
    type: 'button' as const,
    name,
    tabIndex: name === stop ? 0 : -1,
    onMouseDown: (event: MouseEvent) => event.preventDefault(),
  })

  const url = page?.url ?? ''
  const loading = page?.loading ?? false
  const noPage = page === null || page.covered || (url === '' && !loading)
  /** There is no page to see: it couldn't load or crashed. */
  const failed = page?.problem !== undefined && page.problem.kind !== 'unresponsive'
  const percent = `${Math.round((page?.zoom ?? 1) * 100)}%`
  const item = (id: string) => findItem(menus, id)
  const wheel = mac ? undefined : 'Ctrl+mouse wheel'
  const viewing = viewerMode === 'on' || viewerMode === 'empty'

  const groups: { label: string; buttons: IconButton[] }[] = [
    {
      label: 'Navigation',
      buttons: [
        {
          name: 'back',
          label: 'Back',
          keys: item(ICON_ITEMS.back)?.accelerator,
          show: icons.back,
          disabled: noPage || !page.canGoBack,
          run: navigation.back,
        },
        {
          name: 'forward',
          label: 'Forward',
          keys: item(ICON_ITEMS.forward)?.accelerator,
          show: icons.forward,
          disabled: noPage || !page.canGoForward,
          run: navigation.forward,
        },
        loading && !noPage
          ? { name: 'reload', label: 'Stop loading', show: icons.stop, run: navigation.stop }
          : {
              name: 'reload',
              label: 'Reload page',
              keys: item(ICON_ITEMS.reload)?.accelerator,
              show: icons.reload,
              disabled: noPage,
              run: navigation.reload,
            },
      ],
    },
    {
      label: 'Tabs',
      buttons: [
        {
          name: 'new-tab',
          label: 'New tab',
          keys: item(ICON_ITEMS.newTab)?.accelerator,
          show: icons.newTab,
          path: item(ICON_ITEMS.newTab)?.path,
        },
        {
          name: 'all-tabs',
          label: 'All tabs',
          keys: item(ICON_ITEMS.allTabs)?.accelerator,
          show: icons.allTabs,
          path: item(ICON_ITEMS.allTabs)?.path,
        },
      ],
    },
    {
      label: 'Page zoom',
      buttons: [
        {
          name: 'zoom-out',
          label: 'Zoom page out',
          keys: wheel,
          show: icons.zoomOut,
          disabled: noPage || failed,
          run: () => navigation.zoom(-1),
        },
        {
          name: 'zoom-reset',
          label: `Page zoom ${percent}, reset to 100%`,
          show: percent,
          disabled: noPage || failed,
          run: () => navigation.zoom(0),
        },
        {
          name: 'zoom-in',
          label: 'Zoom page in',
          keys: wheel,
          show: icons.zoomIn,
          disabled: noPage || failed,
          run: () => navigation.zoom(1),
        },
      ],
    },
    {
      label: 'Reading',
      buttons: [
        {
          name: 'viewer',
          label: 'Viewer mode',
          keys: item(ICON_ITEMS.viewer)?.accelerator,
          show: icons.viewer,
          disabled: noPage || failed || viewerMode === 'none',
          pressed: viewing,
          run: viewer.toggle,
        },
      ],
    },
  ]

  const onIcon = (event: MouseEvent, { disabled, path, run }: IconButton) => {
    // No press before it: Enter or Space. The keyboard stays on the ribbon then, to press again.
    const byKeys = event.detail === 0
    if (open) setOpen(null)
    if (path) {
      if (byKeys) pressed()
      pick(path)
      return
    }
    if (!disabled) void run?.().catch(report)
    if (!byKeys) leave()
  }

  return (
    <div
      ref={ribbon}
      className="ribbon"
      role="toolbar"
      aria-label="Ribbon"
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        if (!ribbon.current?.contains(event.relatedTarget)) cameFrom.current = event.relatedTarget
      }}
    >
      {groups.map(({ label, buttons }) => (
        <div key={label} className="ribbon-group" role="group" aria-label={label}>
          {buttons.map((button) => (
            <button
              key={button.name}
              {...common(button.name)}
              className="ribbon-icon"
              aria-label={button.label}
              title={button.keys ? `${button.label} (${showKeys(button.keys)})` : button.label}
              aria-disabled={button.disabled ?? false}
              aria-pressed={button.pressed}
              onPointerDown={pressed}
              onClick={(event) => onIcon(event, button)}
            >
              {button.show}
            </button>
          ))}
        </div>
      ))}
      {folders.length > 0 && (
        <div className="ribbon-group" role="group" aria-label="More commands">
          {folders.map((folder, index) => (
            <button
              key={folder.name}
              {...common(folder.name)}
              ref={open?.index === index ? opener : undefined}
              className="ribbon-folder"
              aria-label={folder.label}
              title={folder.label}
              aria-haspopup="menu"
              aria-expanded={open?.index === index}
              onPointerDown={() => {
                pressed()
                if (!open) load()
              }}
              onClick={(event) => {
                const byKeys = event.detail === 0
                if (open?.index === index) {
                  close()
                  leave()
                  return
                }
                if (byKeys) pressed()
                show(index, byKeys)
              }}
              onPointerEnter={() => open && open.index !== index && show(index, false)}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowDown') return
                event.preventDefault()
                pressed()
                show(index, true)
              }}
            >
              {folderIcons[folder.name]}
              <span className="ribbon-label">{folder.label}</span>
              {chevron}
            </button>
          ))}
        </div>
      )}
      {open && current && (
        <PageOverlay name={MENU_POPUP} place={api.barPlace} opener={opener} width={POPUP_WIDTH}>
          <FolderPopup
            folder={current}
            byKeys={open.byKeys}
            onPick={(picked) => {
              close()
              pick(picked.path)
            }}
            onStep={(step) => show(beside(open.index, step), true)}
            onClose={() => {
              close()
              leave()
            }}
            onDismiss={() => setOpen(null)}
          />
        </PageOverlay>
      )}
    </div>
  )
}

const showKeys = (keys: string) => keys.replace(/Left$/, '←').replace(/Right$/, '→')
