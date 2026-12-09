import { useEffect } from 'react'
import type { StacksState } from '../../stacks/ipc'
import { Conversation } from './Conversation'
import { useAgentState } from './useAgentState'
import { useStacksState } from './useStacksState'

const statusText = { running: 'Working…', ready: 'Ready', error: 'Failed' } as const

/**
 * A result page, over the page area while its stack is the current one (it has no tab): the
 * request and its run's conversation, whose answer arrives in the background. Shown, it loses its
 * ready mark. A follow-up typed in the prompt meanwhile continues this conversation.
 */
export function ResultView() {
  const agent = useAgentState()
  const stacks: StacksState | null = useStacksState()
  const id = stacks?.current?.result
  const result = id === undefined ? undefined : agent?.results.find((r) => r.id === id)
  const status = result?.status

  useEffect(() => {
    if (id === undefined || status === undefined || status === 'running') return
    window.antimony.agent.resultSeen(id).catch((reason: unknown) => console.error(reason))
  }, [id, status])

  if (id === undefined) return null
  return (
    <section className="result-view" aria-label="Result">
      <header className="result-header">
        <h2 className="result-title">{result?.title || stacks?.current?.rows[0]?.title}</h2>
        <span className={`result-status ${status ?? 'closed'}`} role="status">
          {status ? statusText[status] : 'Closed'}
        </span>
      </header>
      {result && <Conversation items={result.items} />}
    </section>
  )
}
