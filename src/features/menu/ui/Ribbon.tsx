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
import { findItem, ICON_ITEMS, ribbonFolders, type FolderName } from '../shared/ribbon'
import { FolderItems } from './FolderItems'
import { chevron, folderIcons, icons } from './icons'
import { MenuPopup } from './MenuPopup'
import { SoundItems } from './SoundItems'
import { updateButton } from './update-button'

const POPUP_WIDTH = 300
/** Titles of pages are longer than commands. */
const SOUND_WIDTH = 380

/** What opens below the ribbon: a folder, or the list of pages to mute. */
type PopupName = FolderName | 'sound'

const report = (reason: unknown) => console.error(reason)

/** What a bridge tells: its state now, then every change. */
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
  /** Something goes on: in the accent colour. */
  active?: boolean
  /** Words beside the icon, left out in a narrow window. */
  text?: string
  /** Added to the hint. */
  note?: string
  /** Runs this menu item, which says itself what gets the keyboard… */
  path?: string[] | undefined
  /** …or does this and leaves the keyboard where it was. */
  run?: () => Promise<void>
}

/**
 * The ribbon on the top edge of every window (ADR 0047): icons for what acts at once on the page
 * (back, reload, zoom, viewer mode) or on all pages (mute, with a list to mute single ones), and folder buttons for the rest of the application menu. Alt does
 * nothing here: it belongs to shortcuts such as Alt+→. macOS keeps its own menu bar, so no folders there.
 */
export function Ribbon() {
  const { menu: api, navigation, stacks, update, viewer } = window.antimony
  const page = usePageState(navigation.state, navigation.onStateChanged)
  const viewerMode = usePageState(viewer.state, viewer.onStateChanged)?.mode ?? 'none'
  const updating = updateButton(usePageState(update.state, update.onStateChanged))
  const sounds = usePageState(stacks.sound, stacks.onSoundChanged) ?? []
  /** `muted`: nothing is heard, and unmuting could change that. */
  const soundState = sounds.some((sound) => sound.audible && !sound.muted)
    ? 'playing'
    : sounds.some((sound) => sound.muted)
      ? 'muted'
      : 'silent'
  const muted = soundState === 'muted'
  const [menus, setMenus] = useState<MenuEntry[]>([])
  const [open, setOpen] = useState<{ name: PopupName; byKeys: boolean } | null>(null)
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
  const current = folders.find((folder) => folder.name === open?.name)
  /** In the ribbon's order. */
  const popups: PopupName[] = ['sound', ...folders.map((folder) => folder.name)]

  const pressed = () => {
    if (!open) void api.barOpening().catch(report)
  }
  const show = (name: PopupName, byKeys: boolean) => {
    setStop(name)
    setOpen({ name, byKeys })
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
  /** What a button that opens a popup has besides. */
  const opens = (name: PopupName) => ({
    ...common(name),
    ref: open?.name === name ? opener : undefined,
    'aria-haspopup': 'menu' as const,
    'aria-expanded': open?.name === name,
    onPointerDown: () => {
      pressed()
      if (!open) load()
    },
    onClick: (event: MouseEvent) => {
      const byKeys = event.detail === 0
      if (open?.name === name) {
        close()
        leave()
        return
      }
      if (byKeys) pressed()
      show(name, byKeys)
    },
    onPointerEnter: () => {
      if (open && open.name !== name) show(name, false)
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== 'ArrowDown') return
      event.preventDefault()
      pressed()
      show(name, true)
    },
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
    {
      label: 'Sound',
      buttons: [
        {
          name: 'mute',
          label: muted ? 'Unmute all pages' : 'Mute all pages',
          show: icons[soundState],
          active: soundState === 'playing',
          ...(soundState === 'playing' && { note: 'a page plays sound' }),
          disabled: sounds.length === 0,
          pressed: muted,
          run: () => stacks.muteAll(!muted),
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

  const iconButton = (button: IconButton) => (
    <button
      key={button.name}
      {...common(button.name)}
      className={`ribbon-icon${button.active ? ' active' : ''}`}
      aria-label={button.label}
      title={hintOf(button)}
      aria-disabled={button.disabled ?? false}
      aria-pressed={button.pressed}
      onPointerDown={pressed}
      onClick={(event) => onIcon(event, button)}
    >
      {button.show}
      {button.text && <span className="ribbon-label">{button.text}</span>}
    </button>
  )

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
          {buttons.map(iconButton)}
          {label === 'Sound' && (
            <button
              {...opens('sound')}
              className="ribbon-more"
              aria-label="Mute single pages"
              title="Mute single pages"
            >
              {chevron}
            </button>
          )}
        </div>
      ))}
      {folders.length > 0 && (
        <div className="ribbon-group" role="group" aria-label="More commands">
          {folders.map((folder) => (
            <button
              key={folder.name}
              {...opens(folder.name)}
              className="ribbon-folder"
              aria-label={folder.label}
              title={folder.label}
            >
              {folderIcons[folder.name]}
              <span className="ribbon-label">{folder.label}</span>
              {chevron}
            </button>
          ))}
        </div>
      )}
      {updating && (
        <div className="ribbon-group ribbon-update" role="group" aria-label="Update">
          {iconButton({ name: 'update', show: icons.update, run: update.run, ...updating })}
        </div>
      )}
      {open && (current || open.name === 'sound') && (
        <PageOverlay
          name={MENU_POPUP}
          place={api.barPlace}
          opener={opener}
          width={current ? POPUP_WIDTH : SOUND_WIDTH}
        >
          <MenuPopup
            label={current?.label ?? 'Mute single pages'}
            byKeys={open.byKeys}
            onStep={(step) => {
              const at = popups.indexOf(open.name) + step
              show(popups[(at + popups.length) % popups.length]!, true)
            }}
            onClose={() => {
              close()
              leave()
            }}
            onDismiss={() => setOpen(null)}
          >
            {current ? (
              <FolderItems
                folder={current}
                onPick={(picked) => {
                  close()
                  pick(picked.path)
                }}
              />
            ) : (
              <SoundItems
                pages={sounds}
                onMute={(page, muted) => void stacks.setMuted(page.stackId, muted).catch(report)}
              />
            )}
          </MenuPopup>
        </PageOverlay>
      )}
    </div>
  )
}

const showKeys = (keys: string) => keys.replace(/Left$/, '←').replace(/Right$/, '→')

const hintOf = ({ label, keys, note }: IconButton) =>
  [keys ? `${label} (${showKeys(keys)})` : label, ...(note ? [note] : [])].join(' – ')
