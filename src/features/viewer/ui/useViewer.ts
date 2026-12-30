import { useEffect, useState } from 'react'
import type { ViewerState } from '../ipc'

/** The viewer of this window's page; null until main has answered. */
export function useViewer(): ViewerState | null {
  const api = window.antimony.viewer
  const [state, setState] = useState<ViewerState | null>(null)
  useEffect(() => {
    let live = true
    const unsubscribe = api.onStateChanged((next) => {
      live = false
      setState(next)
    })
    api
      .state()
      .then((first) => {
        // A change that arrived meanwhile is newer.
        if (live) setState(first)
      })
      .catch((reason: unknown) => console.error(reason))
    return () => {
      live = false
      unsubscribe()
    }
  }, [api])
  return state
}
