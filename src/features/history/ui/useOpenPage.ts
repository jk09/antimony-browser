import { useCallback, useEffect, useRef } from 'react'
import type { AgentState } from '../../agent/ipc'

const report = (reason: unknown) => console.error(reason)

/**
 * Opens a visited page in the stack that contains it (switched to, or restored), else in the
 * current stack; always there while the assistant runs, when stacks can't be switched.
 */
export function useOpenPage(): (url: string) => void {
  const api = window.antimony
  const running = useRef(false)
  useEffect(() => {
    const follow = (state: AgentState) => {
      running.current = state.status !== 'idle'
    }
    api.agent.state().then(follow).catch(report)
    return api.agent.onStateChanged(follow)
  }, [api])

  return useCallback(
    (url) => {
      const open = async () => {
        if (running.current || !(await api.stacks.openVisited(url))) await api.navigation.go(url)
      }
      open().catch(report)
    },
    [api],
  )
}
