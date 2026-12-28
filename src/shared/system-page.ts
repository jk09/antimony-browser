import type { SystemPageId, SystemState } from '../features/stacks/ipc'

/** Where one of the browser's own pages (history, skills…) stands in the System stack. */
export interface SystemPage {
  open: boolean
  /** Shown in the page area; an open page that isn't keeps its state, like a tab. */
  shown: boolean
  /** Changes each time a page is asked for, so the shown one can take the keyboard. */
  asked: number
}

export const closedPage: SystemPage = { open: false, shown: false, asked: 0 }

interface Stacks {
  system(): Promise<SystemState>
  onSystemChanged(listener: (state: SystemState) => void): () => void
}

/**
 * Calls `listener` whenever `page` is opened, shown, left or closed (`onClose` too then, to drop
 * what it held). Returns an unsubscribe function.
 */
export function followSystemPage(
  stacks: Stacks,
  page: SystemPageId,
  listener: (state: SystemPage) => void,
  onClose?: () => void,
): () => void {
  let live = true
  let known = false
  let open = false
  const update = (state: SystemState) => {
    known = true
    const wasOpen = open
    open = state.open.includes(page)
    if (!open && !wasOpen) return
    listener({ open, shown: state.shown === page, asked: state.asked })
    if (!open) onClose?.()
  }
  // Pages opened before this subscribed (the chrome UI was reloaded).
  stacks
    .system()
    .then((state) => {
      if (live && !known) update(state)
    })
    .catch((reason: unknown) => console.error(reason))
  const unsubscribe = stacks.onSystemChanged(update)
  return () => {
    live = false
    unsubscribe()
  }
}
