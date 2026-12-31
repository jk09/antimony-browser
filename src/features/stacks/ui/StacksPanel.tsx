import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { StacksState } from '../ipc'
import { useLive } from './parts'
import { ResizeEdge } from './ResizeEdge'
import { TabList } from './TabList'

export const PANEL_WIDTH = { min: 200, max: 700 }
export const DEFAULT_WIDTH = 280

/**
 * The stacks panel: the current stack's pages, docked on the left edge of the window as a list or
 * on the top edge as breadcrumbs (`StacksState.breadcrumbs`, for every window). Ctrl/Cmd+B shows or hides it, Ctrl/Cmd+E shows it and focuses the pages. It stays
 * mounted while hidden, whichever way it shows the pages, so the stack shortcuts keep working. `ownWindow`: in the window of one stack.
 * `startShown`: whether the list is shown at first; breadcrumbs always are, as they take none of the page's width.
 */
export function StacksPanel({
  ownWindow = false,
  startShown = true,
}: {
  ownWindow?: boolean
  startShown?: boolean
}) {
  const api = window.antimony
  const breadcrumbs =
    useLive<StacksState>(api.stacks.state, api.stacks.onChanged)?.breadcrumbs ?? false
  /** What was asked for in this window; until then the layout decides. */
  const [chosen, setChosen] = useState<boolean | null>(null)
  const shown = chosen ?? (breadcrumbs || startShown)
  const [width, setWidth] = useState(DEFAULT_WIDTH)
  const panel = useRef<HTMLElement>(null)
  // Read by the toggle listener, subscribed once: rapid toggles each see the latest state.
  const latest = useRef(shown)
  useEffect(() => {
    latest.current = shown
  }, [shown])

  const show = useCallback((next: boolean) => {
    latest.current = next
    setChosen(next)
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
      className={`stacks-panel${breadcrumbs ? ' breadcrumbs' : ''}`}
      aria-label="Page list"
      hidden={!shown}
      style={breadcrumbs ? undefined : { flexBasis: width }}
    >
      {/* Rendered at once, so the tree can take focus right after. */}
      <TabList
        ownWindow={ownWindow}
        breadcrumbs={breadcrumbs}
        searchWidth={width - 13}
        onReveal={() => flushSync(() => show(true))}
      />
      {!breadcrumbs && (
        <ResizeEdge
          label="Resize page list"
          width={width}
          limits={PANEL_WIDTH}
          onResize={setWidth}
        />
      )}
    </aside>
  )
}
