import { useEffect, useState } from 'react'
import type { StacksState } from '../../stacks/ipc'

/** The stacks (which one is current, and whether it is a result page), kept up to date. */
export function useStacksState(): StacksState | null {
  const [state, setState] = useState<StacksState | null>(null)
  useEffect(() => {
    let live = true
    window.antimony.stacks
      .state()
      .then((initial) => live && setState((current) => current ?? initial))
      .catch((reason: unknown) => console.error(reason))
    const unsubscribe = window.antimony.stacks.onChanged(setState)
    return () => {
      live = false
      unsubscribe()
    }
  }, [])
  return state
}
