import { useCallback, useEffect, useRef, useState } from 'react'
import type { AgentState } from '../../agent/ipc'
import { ApprovalCard } from './ApprovalCard'
import { CornerBadge } from './CornerBadge'
import { FieldOfView } from './FieldOfView'
import { Prompt } from './Prompt'
import { useSubscription } from './useSubscription'

/**
 * The prompt's place in the window: a popup in the field of view (the middle of the page),
 * opened and closed by Ctrl/Cmd+L, +I or +Alt+I, which also asks the assistant's approvals, and the
 * corner badge. While the popup is open the page view is hidden and a snapshot shows in its place.
 */
export function PromptHost() {
  const api = window.antimony
  const agent = useSubscription<AgentState>(api.agent.state, api.agent.onStateChanged)
  // The popup's page snapshot while open (undefined: closed; null: no snapshot).
  const [snapshot, setSnapshot] = useState<string | null | undefined>(undefined)
  const [focusRequest, setFocusRequest] = useState(0)
  const isOpen = useRef(false)

  const close = useCallback(
    (focusPage: boolean) => {
      if (!isOpen.current) return
      isOpen.current = false
      setSnapshot(undefined)
      api.prompt
        .uncoverPage()
        .then(() => (focusPage ? api.prompt.focusPage() : undefined))
        .catch((reason: unknown) => console.error(reason))
    },
    [api],
  )
  const open = useCallback(() => {
    setFocusRequest((n) => n + 1)
    if (isOpen.current) return
    isOpen.current = true
    setSnapshot(null)
    api.prompt
      .coverPage()
      .then((picture) => {
        // Closed again before the snapshot arrived: the page view is hidden now, show it.
        if (isOpen.current) setSnapshot(picture)
        else void api.prompt.uncoverPage()
      })
      .catch((reason: unknown) => console.error(reason))
  }, [api])

  useEffect(
    () =>
      api.prompt.onOpen(() => {
        // An approval keeps the popup open until it is answered.
        if (isOpen.current && agent?.status !== 'awaiting-approval') close(true)
        else open()
      }),
    [api, open, close, agent],
  )

  // An approval opens the popup where the user is looking; answered, the popup goes.
  const approval = agent?.status === 'awaiting-approval' ? agent.approval : null
  const asked = useRef(false)
  useEffect(
    () =>
      api.agent.onStateChanged((state) => {
        if (state.status === 'awaiting-approval' && state.approval) {
          asked.current = true
          open()
        } else if (asked.current) {
          asked.current = false
          close(true)
        }
      }),
    [api, open, close],
  )

  return (
    <>
      {snapshot !== undefined &&
        (approval ? (
          <FieldOfView
            snapshot={snapshot}
            label="Approve action"
            role="alertdialog"
            // An approval is answered, not dismissed.
            onClose={() => {}}
          >
            <ApprovalCard approval={approval} />
          </FieldOfView>
        ) : (
          <FieldOfView snapshot={snapshot} label="Prompt" onClose={() => close(true)}>
            <Prompt
              focusRequest={focusRequest}
              onDone={() => close(false)}
              onEscape={() => close(true)}
            />
          </FieldOfView>
        ))}
      <CornerBadge />
    </>
  )
}
