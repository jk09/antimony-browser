import { useEffect } from 'react'
import { ThemeApplier } from '../../features/appearance/ui/ThemeApplier'
import { FindBar } from '../../features/find/ui/FindBar'
import { AddressBar } from '../../features/navigation/ui/AddressBar'
import { PageArea } from '../../features/navigation/ui/PageArea'
import { StacksPanel } from '../../features/stacks/ui/StacksPanel'
import { useLive } from '../../features/stacks/ui/parts'
import type { StacksState } from '../../features/stacks/ipc'

/**
 * The chrome UI of a stack in a window of its own: its pages, the address bar, the page and find in
 * page. Main
 * answers only what these need there, so nothing else of the chrome UI can be mounted here (ADR 0033).
 */
export function StackWindow() {
  const { state, onChanged } = window.antimony.stacks
  const current = useLive<StacksState>(state, onChanged)?.current
  const page = current?.rows.find((row) => row.id === current.activeId)
  const title = [page?.title || page?.url, current?.name, 'Antimony'].filter(Boolean).join(' – ')
  useEffect(() => {
    document.title = title
  }, [title])
  return (
    <div className="shell">
      <ThemeApplier />
      <StacksPanel ownWindow />
      <div className="workspace">
        <div className="page-column">
          <div className="address-row">
            <AddressBar />
          </div>
          <PageArea />
          <FindBar />
        </div>
      </div>
    </div>
  )
}
