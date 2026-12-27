import { useEffect, useRef, useState, type FocusEvent, type FormEvent } from 'react'

const COPIED_MS = 1500

/**
 * The thin bar over the page area showing the page's address. A click turns it into a text box:
 * Enter loads the address in the current tab, Copy copies what is in the box, Escape or leaving
 * the bar puts the page's address back.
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

  // The chrome UI is denied the clipboard permission; copying the box's selection needs none.
  const copy = () => {
    input.current?.focus()
    input.current?.select()
    if (document.execCommand('copy')) setCopied(true)
  }

  const leave = (event: FocusEvent<HTMLFormElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) close()
  }

  if (!editing) {
    return (
      <button
        ref={display}
        type="button"
        className="address-bar address-display"
        aria-label={url ? `Page address: ${url}` : 'Enter a web address'}
        title={url ? `${url}\nClick to edit or copy` : undefined}
        onClick={() => setDraft(url)}
      >
        <span>{url || 'Enter a web address'}</span>
      </button>
    )
  }
  return (
    <form
      className="address-bar"
      onSubmit={submit}
      onBlur={leave}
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
      <button
        type="button"
        className="address-copy"
        title="Copy the address"
        disabled={draft === ''}
        // Keeps focus in the box, so the bar stays open.
        onMouseDown={(event) => event.preventDefault()}
        onClick={copy}
      >
        <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
      </button>
    </form>
  )
}
