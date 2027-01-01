import { useEffect } from 'react'
import { useLive } from '../../features/stacks/ui/parts'
import { SYSTEM_STACK, type StacksState } from '../../features/stacks/ipc'

/**
 * Names every window the same way: the page, its tab (once it has a name; the browser's own
 * pages need none) and the browser.
 * Main adds the version (`versionedTitles`).
 */
export function WindowTitle() {
  const { state, onChanged } = window.antimony.stacks
  const current = useLive<StacksState>(state, onChanged)?.current
  const page = current?.rows.find((row) => row.id === current.activeId)
  const tab = current?.id === SYSTEM_STACK ? '' : current?.name
  const title = [page?.title || page?.url, tab, 'Antimony'].filter(Boolean).join(' – ')
  useEffect(() => {
    document.title = title
  }, [title])
  return null
}
