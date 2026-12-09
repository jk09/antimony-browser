import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import type { NavigationState } from '../../features/navigation/ipc'

export const MIN_WIDTH = 300
export const MAX_WIDTH = 720
export const DEFAULT_WIDTH = 400
const KEY_STEP = 16

/** The panel width for a requested one: within the limits, rounded to whole pixels. */
export function clampWidth(requested: number): number {
  return Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, requested)))
}

/**
 * The side panel, docked on the right edge of the window: the header (stacks' tree, or the page
 * title and URL) and an overlay below it (history's view). It starts hidden, so the page has the
 * whole window; Ctrl/Cmd+B shows or hides it (it has no close button: it is only ever hidden,
 * never removed) and opening history shows it. Its width only changes when the user drags its
 * edge. It belongs to the app shell: features fill its slots from `App.tsx`; the toggle
 * (Ctrl/Cmd+B, `prompt:toggle`) comes from prompt's main, which catches the key in pages too.
 */
export function SidePanel({
  header,
  overlay,
}: {
  /** Replaces the page title and URL in the header (stacks' navigation tree). */
  header?: ReactNode
  /** Fills the panel below the header when it renders anything (history's view). */
  overlay?: ReactNode
}) {
  const api = window.antimony
  const [shown, setShown] = useState(false)
  const [width, setWidth] = useState(DEFAULT_WIDTH)
  const [navigation, setNavigation] = useState<NavigationState | null>(null)
  const panel = useRef<HTMLElement>(null)

  useEffect(() => api.navigation.onStateChanged(setNavigation), [api])
  useEffect(() => api.history.onOpen(() => setShown(true)), [api])
  // Read by the toggle listener, subscribed once: rapid toggles each see the latest state.
  const latest = useRef(shown)
  useLayoutEffect(() => {
    latest.current = shown
  })
  useEffect(
    () =>
      api.prompt.onToggle(() => {
        const next = !latest.current
        latest.current = next
        setShown(next)
        if (!next) void api.prompt.focusPage()
      }),
    [api],
  )
  // Shown, the panel takes focus so its tree is a key press away; hidden, the page has it.
  useEffect(() => {
    if (shown) panel.current?.focus()
  }, [shown])

  const startResize = (event: PointerEvent<HTMLDivElement>) => {
    const handle = event.currentTarget
    const right = handle.parentElement?.getBoundingClientRect().right ?? window.innerWidth
    handle.setPointerCapture(event.pointerId)
    const move = (moveEvent: globalThis.PointerEvent) =>
      setWidth(clampWidth(right - moveEvent.clientX))
    const up = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', up)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', up)
  }

  // The handle is on the left edge: ← widens the panel, → narrows it.
  const resizeByKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const delta = { ArrowLeft: KEY_STEP, ArrowRight: -KEY_STEP }[event.key]
    if (delta === undefined) return
    event.preventDefault()
    setWidth((current) => clampWidth(current + delta))
  }

  const title = navigation?.title || navigation?.url

  return (
    <aside
      ref={panel}
      className="assistant-panel"
      aria-label="Stacks"
      hidden={!shown}
      tabIndex={-1}
      style={{ flexBasis: width }}
    >
      <div
        className="assistant-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panel"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={startResize}
        onKeyDown={resizeByKey}
      />
      <header className={`assistant-header${header ? ' custom' : ''}`}>
        {header ?? (
          <div className="assistant-page" data-testid="page-info">
            <span className="assistant-page-title">{title || 'New tab'}</span>
            {navigation?.title && <span className="assistant-page-url">{navigation.url}</span>}
          </div>
        )}
      </header>
      <div className="assistant-body">{overlay}</div>
    </aside>
  )
}
