import { useEffect, useRef, useState, type FocusEvent, type FormEvent } from 'react'

const COPIED_MS = 1500

/**
 * Copies text without the clipboard permission (the chrome UI is denied every permission) and
 * without touching the focus or the selection. False if nothing was copied.
 */
function copyText(text: string): boolean {
  let done = false
  const write = (event: ClipboardEvent) => {
    event.preventDefault()
    event.stopImmediatePropagation()
    event.clipboardData?.setData('text/plain', text)
    done = event.clipboardData !== null
  }
  document.addEventListener('copy', write, { capture: true })
  try {
    document.execCommand('copy')
  } finally {
    document.removeEventListener('copy', write, { capture: true })
  }
  return done
}

/** Two sheets; a tick once copied. */
function CopyIcon({ copied }: { copied: boolean }) {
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
      {copied ? (
        <path d="M3 8.5l3.2 3.2L13 5" />
      ) : (
        <>
          <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
          <path d="M3.5 10.5h-.5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h6.5a1 1 0 0 1 1 1v.5" />
        </>
      )}
    </svg>
  )
}

/**
 * The thin bar over the page area showing the page's address. A click turns it into a text box:
 * Enter loads the address in the current tab, Escape or leaving the bar puts the page's address
 * back. The copy icon beside it copies what the bar shows, edited or not, in one click.
 */
export function AddressBar() {
  const api = window.antimony.navigation
  const [url, setUrl] = useState('')
  /** The text being edited; null while the bar only shows the address. */
  const [draft, setDraft] = useState<string | null>(null)
  const [invalid, setInvalid] = useState(false)
  const [copied, setCopied] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const display = useRef<HTMLButtonElement>(null)
  const refocus = useRef(false)
  const editing = draft !== null

  useEffect(() => {
    let current = true
    const unsubscribe = api.onStateChanged((state) => {
      current = false
      setUrl(state.url)
    })
    // A page restored at start may have loaded before this subscribed.
    api
      .state()
      .then((state) => {
        if (current) setUrl(state.url)
      })
      .catch((reason: unknown) => console.error(reason))
    return () => {
      current = false
      unsubscribe()
    }
  }, [api])

  useEffect(() => {
    if (editing) {
      const box = input.current
      box?.focus()
      // Backward, so a long address shows its start: the site.
      box?.setSelectionRange(0, box.value.length, 'backward')
    } else if (refocus.current) {
      refocus.current = false
      display.current?.focus()
    }
  }, [editing])

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])

  const close = () => {
    setDraft(null)
    setInvalid(false)
    setCopied(false)
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const target = api.toUrl(draft ?? '')
    if (target === null) {
      setInvalid(true)
      return
    }
    close()
    // Main gives the page the keyboard.
    api.go(target).catch((reason: unknown) => console.error(reason))
  }

  const copy = () => {
    if (copyText(draft ?? url)) setCopied(true)
  }

  const leave = (event: FocusEvent<HTMLDivElement>) => {
    if (editing && !event.currentTarget.contains(event.relatedTarget)) close()
  }

  return (
    <div className="address-bar" onBlur={leave}>
      {editing ? (
        <form
          className="address-form"
          onSubmit={submit}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return
            event.preventDefault()
            refocus.current = true
            close()
          }}
        >
          <input
            ref={input}
            type="text"
            aria-label="Page address"
            aria-invalid={invalid}
            aria-describedby={invalid ? 'address-error' : undefined}
            placeholder="Enter a web address"
            autoComplete="off"
            spellCheck={false}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value)
              setInvalid(false)
              setCopied(false)
            }}
          />
          {invalid && (
            <span id="address-error" className="address-error" role="alert">
              Not a web address
            </span>
          )}
        </form>
      ) : (
        <button
          ref={display}
          type="button"
          className="address-display"
          aria-label={url ? `Page address: ${url}` : 'Enter a web address'}
          title={url ? `${url}\nClick to edit` : undefined}
          onClick={() => {
            setCopied(false)
            setDraft(url)
          }}
        >
          <span>{url || 'Enter a web address'}</span>
        </button>
      )}
      <button
        type="button"
        className={`address-copy${copied ? ' copied' : ''}`}
        aria-label={copied ? 'Address copied' : 'Copy address'}
        aria-live="polite"
        title={copied ? 'Copied' : 'Copy address'}
        disabled={(draft ?? url) === ''}
        // Keeps focus in the text box, so an edit isn't lost.
        onMouseDown={(event) => event.preventDefault()}
        onClick={copy}
      >
        <CopyIcon copied={copied} />
      </button>
    </div>
  )
}
