import { useEffect, useState } from 'react'
import type { ClosedPages } from '../ipc'
import { counted } from './parts'

/** How long Undo is offered; the time starts again after the pointer or the keyboard was on it. */
export const UNDO_MS = 10_000

function Offer({
  closed,
  disabled,
  onUndo,
}: {
  closed: ClosedPages
  disabled: boolean
  onUndo: (closedId: number) => void
}) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [expired, setExpired] = useState(false)
  const held = hovered || focused
  useEffect(() => {
    if (held) return
    const timer = setTimeout(() => setExpired(true), UNDO_MS)
    return () => clearTimeout(timer)
  }, [held])
  if (expired) return null
  return (
    <div
      className="stack-undo"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <p>
        {'unpinned' in closed ? (
          <>
            Closed {counted(closed.unpinned, 'page')}
            <span>not pinned</span>
          </>
        ) : (
          <>
            Closed <strong title={closed.title}>{closed.title}</strong>
            <span>and {counted(closed.children, 'page')} opened from it</span>
          </>
        )}
      </p>
      <button
        type="button"
        disabled={disabled}
        title={
          disabled ? 'Stop the assistant first to bring the pages back' : 'Bring the pages back'
        }
        onClick={() => onUndo(closed.id)}
      >
        Undo
      </button>
    </div>
  )
}

/** Says for a while what a close took besides the page it was asked for, with an Undo button. */
export function UndoClose({
  closed,
  disabled,
  onUndo,
}: {
  closed: ClosedPages | undefined
  /** The assistant runs. */
  disabled: boolean
  onUndo: (closedId: number) => void
}) {
  // The live region is there before its text, so screen readers announce it.
  return (
    <div aria-live="polite">
      {closed && <Offer key={closed.id} closed={closed} disabled={disabled} onUndo={onUndo} />}
    </div>
  )
}
