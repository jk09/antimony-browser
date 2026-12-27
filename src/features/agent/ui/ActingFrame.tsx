import type { ReactNode } from 'react'
import { isActing } from '../ipc'
import { useAgentState } from './useAgentState'

/** Draws an accent frame around the page area while the assistant drives the page. */
export function ActingFrame({ children }: { children: ReactNode }) {
  const state = useAgentState()
  const acting = state !== null && isActing(state)
  return (
    <div className={`acting-frame${acting ? ' acting' : ''}`} data-testid="acting-frame">
      {children}
    </div>
  )
}
