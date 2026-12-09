import type { ReactNode } from 'react'
import { useAgentState } from './useAgentState'

/**
 * Draws an accent frame around the page area while the assistant drives the page; not while its
 * run works for a result page in the background.
 */
export function ActingFrame({ children }: { children: ReactNode }) {
  const state = useAgentState()
  const acting = state !== null && state.status !== 'idle' && state.activity?.resultId == null
  return (
    <div className={`acting-frame${acting ? ' acting' : ''}`} data-testid="acting-frame">
      {children}
    </div>
  )
}
