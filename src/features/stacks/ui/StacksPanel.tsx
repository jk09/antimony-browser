import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ResizeEdge } from './ResizeEdge'
import { TabList } from './TabList'

export const PANEL_WIDTH = { min: 200, max: 700 }
export const DEFAULT_WIDTH = 280

/**
 * The stacks panel, docked on the left edge of the window: the current
 * stack's pages. Ctrl/Cmd+B shows or hides it, Ctrl/Cmd+E shows it and focuses the pages. It stays
 * mounted while hidden, so the stack shortcuts keep working. `ownWindow`: in the window of one stack.
 */
export function StacksPanel({ ownWindow = false }: { ownWindow?: boolean }) {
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

  return (
    <aside
      ref={panel}
      className="stacks-panel"
      aria-label="Stacks"
      hidden={!shown}
      style={{ flexBasis: width }}
    >
      {/* Rendered at once, so the tree can take focus right after. */}
      <TabList ownWindow={ownWindow} onReveal={() => flushSync(() => show(true))} />
      <ResizeEdge
        label="Resize stacks panel"
        width={width}
        limits={PANEL_WIDTH}
        onResize={setWidth}
      />
    </aside>
  )
}
