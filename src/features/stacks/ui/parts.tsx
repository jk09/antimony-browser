// What the tab list and the overview of all stacks share.
import { useEffect, useState, type ReactNode } from 'react'
import type { StackCommand, StackRow, StackSummary } from '../ipc'
import { pageStepKeys, shortcutLabel } from '../shared/keys'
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

/** `Alt+← / Alt+→`, or `Cmd+[ / Cmd+]` on macOS. */
export const pageStepHint = Object.values(pageStepKeys(platform()))
  .map((keys) => keys.replace('Left', '←').replace('Right', '→'))
  .join(' / ')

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

/** Pins a page, so it stays when the others are closed, or unpins it. Always shown on a pinned one. */
export function PinButton({
  row,
  active,
  onPin,
}: {
  row: StackRow
  /** The page on screen: Tab reaches its buttons. */
  active: boolean
  onPin: (row: StackRow) => void
}) {
  const pinned = row.pinned === true
  return (
    <button
      type="button"
      className={`stack-pin${pinned ? ' pinned' : ''}`}
      aria-label={`Pin ${row.title || row.url}`}
      aria-pressed={pinned}
      title={pinned ? 'Unpin page' : 'Pin page: it stays when you close the unpinned ones'}
      tabIndex={active ? 0 : -1}
      onClick={(event) => {
        event.stopPropagation()
        onPin(row)
      }}
    >
      <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" focusable="false">
        <path
          d="M5.5 2h5M6.3 2v4.6L4 9.5h8L9.7 6.6V2M8 9.5V14"
          fill={pinned ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  )
}

/** A window with an arrow leaving it, or coming back into it. */
export function WindowIcon({ back = false }: { back?: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M7 3H3.5A1.5 1.5 0 0 0 2 4.5v8A1.5 1.5 0 0 0 3.5 14h8a1.5 1.5 0 0 0 1.5-1.5V9" />
      <path d={back ? 'M14 2L7.5 8.5M7.5 4.5v4h4' : 'M7.5 8.5L14 2M10 2h4v4'} />
    </svg>
  )
}

export function SearchIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="6.8" cy="6.8" r="4.6" />
      <path d="M10.4 10.4L14 14" />
    </svg>
  )
}

/** What the button switches to: a row of breadcrumbs over the page, or a list beside it. */
export function LayoutIcon({ breadcrumbs }: { breadcrumbs: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
      <path d={breadcrumbs ? 'M2 6.5h12' : 'M6.5 2.5v11'} />
    </svg>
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
