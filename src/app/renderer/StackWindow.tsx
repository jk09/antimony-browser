import { useEffect, useState } from 'react'
import { ActingFrame } from '../../features/agent/ui/ActingFrame'
import { DebugPanel } from '../../features/agent/ui/DebugPanel'
import { ThemeApplier } from '../../features/appearance/ui/ThemeApplier'
import { FindBar } from '../../features/find/ui/FindBar'
import { PageArea } from '../../features/navigation/ui/PageArea'
import { UnresponsiveBar } from '../../features/navigation/ui/PageProblem'
import { StackOverview } from '../../features/stacks/ui/StackOverview'
import { StacksPanel } from '../../features/stacks/ui/StacksPanel'
import { useLive } from '../../features/stacks/ui/parts'
import { ViewerBar } from '../../features/viewer/ui/ViewerBar'
import type { StacksState } from '../../features/stacks/ipc'
import { Assistant } from './Assistant'
import { Guard } from './Guard'

/** A window at least this wide starts with the page list (breadcrumbs always show), and with the assistant. */
const ROOM_FOR = { list: 1200, assistant: 900 }

/**
 * The chrome UI of a stack in a window of its own: its pages, the page with find in page, and the
 * window's own overview of all stacks and assistant panel. The browser's own pages are the browser
 * window's: main doesn't answer them here, so they can't be mounted (ADR 0036).
 * One that shares the screen with others of its folder starts with the page first: the panels that
 * would leave it no room wait for their shortcuts.
 */
export function StackWindow() {
  const { state, onChanged } = window.antimony.stacks
  const [width] = useState(() => window.innerWidth)
  const current = useLive<StacksState>(state, onChanged)?.current
  const page = current?.rows.find((row) => row.id === current.activeId)
  const title = [page?.title || page?.url, current?.name, 'Antimony'].filter(Boolean).join(' – ')
  useEffect(() => {
    document.title = title
  }, [title])
  return (
    <div className="shell">
      <ThemeApplier />
      <Guard part="The list of pages">
        <StacksPanel ownWindow startShown={width >= ROOM_FOR.list} />
      </Guard>
      {/* Before the assistant panel, as in App. */}
      <Guard part="The overview of all tabs">
        <StackOverview ownWindow />
      </Guard>
      <div className="shell-main">
        <div className="workspace">
          <ActingFrame>
            <div className="page-column">
              <PageArea />
              <UnresponsiveBar />
              <Guard part="The bar under the page">
                <ViewerBar />
                <FindBar />
              </Guard>
            </div>
          </ActingFrame>
          <Guard part="The debugger">
            <DebugPanel />
          </Guard>
        </div>
        <Guard part="The assistant">
          <Assistant startShown={width >= ROOM_FOR.assistant} />
        </Guard>
      </div>
    </div>
  )
}
