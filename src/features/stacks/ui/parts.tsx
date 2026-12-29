// What the tab list and the overview of all stacks share.
import { useEffect, useState, type ReactNode } from 'react'
import type { StackCommand, StackSummary } from '../ipc'
import { shortcutLabel } from '../shared/keys'
import { matchRanges } from '../shared/search'

/** A value the bridge serves once and then reports changes of. */
export function useLive<T>(
  load: () => Promise<T>,
  subscribe: (fn: (value: T) => void) => () => void,
) {
  const [value, setValue] = useState<T | null>(null)
  useEffect(() => {
    let live = true
    load()
      .then((initial) => live && setValue((current) => current ?? initial))
      .catch((reason: unknown) => console.error(reason))
    const unsubscribe = subscribe(setValue)
    return () => {
      live = false
      unsubscribe()
    }
    // load and subscribe are stable bridge functions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return value
}

/** A stack's name as shown; `@name` is only how the prompt refers to it. */
export const labelOf = (stack: { name: string }) => stack.name || 'New tab'

const platform = () => (/Mac/.test(navigator.userAgent) ? 'darwin' : 'other')
/** `Ctrl+R` (`Cmd+R` on macOS) as a hint, and `Control+R` (`Meta+R`) for aria-keyshortcuts. */
export const hint = (command: StackCommand) => shortcutLabel(command, platform())
export const ariaShortcut = (command: StackCommand) =>
  hint(command).replace(/^Cmd/, 'Meta').replace(/^Ctrl/, 'Control')

/** A speaker, struck through while muted. */
function SpeakerIcon({ muted }: { muted: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
      <path d="M2 6h3l4-3v10l-4-3H2z" fill="currentColor" />
      {muted ? (
        <path d="M11 6l4 4m0-4l-4 4" stroke="currentColor" strokeWidth="1.5" fill="none" />
      ) : (
        <path
          d="M11 5.5a3.5 3.5 0 0 1 0 5M12.5 3.5a6 6 0 0 1 0 9"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          fill="none"
        />
      )}
    </svg>
  )
}

/** The stack's sound indicator: nothing while it's silent, else a button that toggles mute. */
export function AudioButton({ stack, label }: { stack: StackSummary; label: string }) {
  if (stack.audio === null) return null
  const muted = stack.audio === 'muted'
  const action = muted ? 'Unmute' : 'Mute'
  return (
    <button
      type="button"
      className={`stack-audio${muted ? ' muted' : ''}`}
      aria-label={`${action} ${label}`}
      aria-pressed={muted}
      title={muted ? 'Tab muted – click to unmute' : 'Playing sound – click to mute'}
      onClick={(event) => {
        event.stopPropagation()
        window.antimony.stacks
          .setMuted(stack.id, !muted)
          .catch((reason: unknown) => console.error(reason))
      }}
    >
      <SpeakerIcon muted={muted} />
    </button>
  )
}

/** `text` with the query's words marked. */
export function Highlight({ text, query }: { text: string; query: string }) {
  const parts: ReactNode[] = []
  let at = 0
  for (const [start, end] of matchRanges(text, query)) {
    if (start > at) parts.push(text.slice(at, start))
    parts.push(
      <mark key={start} className="stack-match">
        {text.slice(start, end)}
      </mark>,
    )
    at = end
  }
  parts.push(text.slice(at))
  return <>{parts}</>
}

export const counted = (count: number, what: string) => `${count} ${what}${count === 1 ? '' : 's'}`
