import { useEffect, useRef } from 'react'
import type { AgentState, Decision } from '../../agent/ipc'

/**
 * An approval the assistant waits for, asked in the field of view: what it wants to do, on which
 * stack when that isn't the one shown, and Allow (focused) / Allow for this run / Deny. Escape
 * denies.
 */
export function ApprovalCard({ approval }: { approval: NonNullable<AgentState['approval']> }) {
  const allow = useRef<HTMLButtonElement>(null)
  useEffect(() => allow.current?.focus(), [approval.description])
  const decide = (decision: Decision) => {
    window.antimony.agent.approve(decision).catch((reason: unknown) => console.error(reason))
  }
  return (
    <div
      className="approval"
      aria-live="assertive"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        decide('deny')
      }}
    >
      <p>
        The assistant wants to: <strong>{approval.description}</strong>
      </p>
      {approval.where && <p className="approval-where">On {approval.where}, not the page shown.</p>}
      <div className="approval-buttons">
        <button ref={allow} type="button" onClick={() => decide('allow')}>
          Allow
        </button>
        <button type="button" onClick={() => decide('allow-run')}>
          Allow for this run
        </button>
        <button type="button" onClick={() => decide('deny')}>
          Deny
        </button>
      </div>
    </div>
  )
}
