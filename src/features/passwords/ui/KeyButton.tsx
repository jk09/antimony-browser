import { useEffect, useState } from 'react'
import { isFillable } from '../shared/match'

/** The key next to the page's address: opens the menu with the logins for the page. */
export function KeyButton() {
  const api = window.antimony
  const [url, setUrl] = useState('')

  useEffect(() => {
    let current = true
    const unsubscribe = api.navigation.onStateChanged((state) => {
      current = false
      setUrl(state.url)
    })
    // A page restored at start may have loaded before this subscribed.
    api.navigation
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

  if (!isFillable(url)) return null
  return (
    <button
      type="button"
      className="key-button"
      aria-label="Passwords for this page"
      aria-haspopup="menu"
      title="Fill or save a login (Ctrl/Cmd+Shift+L)"
      onClick={() => void api.passwords.menu().catch((reason: unknown) => console.error(reason))}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <circle cx="5" cy="8" r="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 8h6.5M11.5 8v2.5M14 8v2" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    </button>
  )
}
