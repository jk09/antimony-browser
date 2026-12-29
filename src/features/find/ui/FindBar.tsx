import { useEffect, useRef, useState } from 'react'
import { MAX_TEXT, type FindResult } from '../ipc'

const report = (reason: unknown) => console.error(reason)

function Icon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/**
 * The bar under the page that finds text in it (Ctrl/Cmd+F). Under, not over: the page view covers
 * whatever is drawn over it, and a bar above would push the page down when it opens.
 */
export function FindBar() {
  const api = window.antimony.find
  const [open, setOpen] = useState(false)
  /** Kept while the bar is closed, for the next Ctrl/Cmd+F. */
  const [text, setText] = useState('')
  const [result, setResult] = useState<FindResult | null>(null)
  /** Counts Ctrl/Cmd+F: each one selects the text, also when the bar is open already. */
  const [asked, setAsked] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const unsubscribe = [
      api.onOpen(() => {
        setOpen(true)
        setAsked((count) => count + 1)
      }),
      api.onClosed(() => setOpen(false)),
      api.onResultChanged(setResult),
    ]
    return () => unsubscribe.forEach((stop) => stop())
  }, [api])

  useEffect(() => {
    if (asked === 0) return
    input.current?.focus()
    input.current?.select()
  }, [asked])

  const search = (value: string) => {
    setText(value)
    setResult(null)
    api.search(value).catch(report)
  }
  // The text of the last time is searched for again when the bar opens.
  const latest = useRef(text)
  useEffect(() => {
    latest.current = text
  }, [text])
  useEffect(() => {
    if (!open) return
    if (latest.current !== '') api.search(latest.current).catch(report)
    return () => setResult(null)
  }, [open, api])

  if (!open) return null

  const step = (direction: 'next' | 'previous') => api.step(direction).catch(report)
  const close = () => {
    setOpen(false)
    api.close().catch(report)
  }
  const none = result?.matches === 0
  return (
    <div
      className="find-bar"
      role="search"
      aria-label="Find in page"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        close()
      }}
    >
      <input
        ref={input}
        type="text"
        aria-label="Find in page"
        aria-invalid={none}
        placeholder="Find in page"
        autoComplete="off"
        spellCheck={false}
        maxLength={MAX_TEXT}
        value={text}
        onChange={(event) => search(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
          event.preventDefault()
          void step(event.shiftKey ? 'previous' : 'next')
        }}
      />
      <span className="find-count" role="status">
        {result && text !== '' && (none ? 'No matches' : `${result.active} of ${result.matches}`)}
      </span>
      <button
        type="button"
        aria-label="Previous match"
        title="Previous match (Shift+Enter)"
        disabled={!result?.matches}
        onClick={() => void step('previous')}
      >
        <Icon path="M3.5 10L8 5.5l4.5 4.5" />
      </button>
      <button
        type="button"
        aria-label="Next match"
        title="Next match (Enter)"
        disabled={!result?.matches}
        onClick={() => void step('next')}
      >
        <Icon path="M3.5 6L8 10.5 12.5 6" />
      </button>
      <button type="button" aria-label="Close find" title="Close (Escape)" onClick={close}>
        <Icon path="M4 4l8 8M12 4l-8 8" />
      </button>
    </div>
  )
}
