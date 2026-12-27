import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { flushSync } from 'react-dom'
import { StackHeader } from './StackHeader'

export const MIN_WIDTH = 200
export const MAX_WIDTH = 600
export const DEFAULT_WIDTH = 280
const KEY_STEP = 16

/** The panel width for a requested one: within the limits, rounded to whole pixels. */
export function clampWidth(requested: number): number {
  return Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, requested)))
}

/**
 * The stacks panel, docked on the left edge of the window: the stack switcher and the current
 * stack's tree. Ctrl/Cmd+B shows or hides it, Ctrl/Cmd+E shows it and focuses the tree. It stays
 * mounted while hidden, so the stack shortcuts keep working.
 */
export function StacksPanel() {
  const api = window.antimony
  const [shown, setShown] = useState(true)
  const [width, setWidth] = useState(DEFAULT_WIDTH)
  const panel = useRef<HTMLElement>(null)
  // Read by the toggle listener, subscribed once: rapid toggles each see the latest state.
  const latest = useRef(true)

  const show = useCallback((next: boolean) => {
    latest.current = next
    setShown(next)
  }, [])

  useEffect(
    () =>
      api.stacks.onCommand((command) => {
        if (command !== 'toggle-panel') return
        const next = !latest.current
        // Focus stays where it is, unless it would be hidden with the panel: then the page gets it.
        const focused = document.activeElement
        if (!next && focused instanceof HTMLElement && panel.current?.contains(focused)) {
          focused.blur()
          void api.prompt.focusPage()
        }
        show(next)
      }),
    [api, show],
  )

  const startResize = (event: PointerEvent<HTMLDivElement>) => {
    const handle = event.currentTarget
    const left = panel.current?.getBoundingClientRect().left ?? 0
    handle.setPointerCapture(event.pointerId)
    const move = (moveEvent: globalThis.PointerEvent) =>
      setWidth(clampWidth(moveEvent.clientX - left))
    const up = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', up)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', up)
  }

  // The handle is on the right edge: → widens the panel, ← narrows it.
  const resizeByKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const delta = { ArrowRight: KEY_STEP, ArrowLeft: -KEY_STEP }[event.key]
    if (delta === undefined) return
    event.preventDefault()
    setWidth((current) => clampWidth(current + delta))
  }

  return (
    <aside
      ref={panel}
      className="stacks-panel"
      aria-label="Stacks"
      hidden={!shown}
      style={{ flexBasis: width }}
    >
      {/* Rendered at once, so the tree can take focus right after. */}
      <StackHeader onReveal={() => flushSync(() => show(true))} />
      <div
        className="stacks-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize stacks"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={startResize}
        onKeyDown={resizeByKey}
      />
    </aside>
  )
}
