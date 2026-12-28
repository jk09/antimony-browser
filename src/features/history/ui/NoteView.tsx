import { useEffect, useState, type KeyboardEvent } from 'react'
import type { HistoryPage } from '../ipc'
import { bare, NoteEditor } from './HistoryView'

/** How long "Bookmarked …" stays. */
const SAVED_MS = 4000

/**
 * The note editor for the current page (Ctrl/Cmd+D, /note), above the conversation, so the page
 * stays in view while the note is written. A page with a note is a bookmark.
 */
export function NoteView() {
  const api = window.antimony
  const [current, setCurrent] = useState<HistoryPage | null | 'missing'>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(
    () =>
      api.history.onOpen((request) => {
        if (!request.note) return
        setSaved(null)
        setError(null)
        api.history
          .current()
          .then((page) => setCurrent(page ?? 'missing'))
          .catch((reason: unknown) => console.error(reason))
      }),
    [api],
  )
  useEffect(() => {
    if (saved === null) return
    const timer = setTimeout(() => setSaved(null), SAVED_MS)
    return () => clearTimeout(timer)
  }, [saved])

  if (current === null && saved === null) return null

  const close = () => {
    setCurrent(null)
    setSaved(null)
    setError(null)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    close()
    void api.prompt.focusPage()
  }
  const save = (page: HistoryPage, note: string | null) => {
    api.history
      .setNote(page.id, note)
      .then(() => {
        setCurrent(null)
        setError(null)
        setSaved(
          note === null ? 'Bookmark removed.' : `Bookmarked ${page.title || bare(page.url)}.`,
        )
      })
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : String(reason)),
      )
  }

  return (
    <section className="note-view" aria-label="Note" onKeyDown={onKeyDown}>
      {saved && (
        <p className="history-notice" role="status">
          {saved}
        </p>
      )}
      {error && (
        <p className="history-notice error" role="alert">
          {error}
        </p>
      )}
      {current === 'missing' && (
        <div className="note-missing">
          <p className="history-notice">This page isn’t in history, so it can’t have a note yet.</p>
          <button type="button" className="assistant-hide" aria-label="Close note" onClick={close}>
            ×
          </button>
        </div>
      )}
      {current !== null && current !== 'missing' && (
        <>
          <p className="note-title">
            Note for <strong>{current.title || bare(current.url)}</strong>
          </p>
          <NoteEditor
            key={current.id}
            initial={current.note ?? ''}
            label="Note for this page"
            onSave={(note) => save(current, note)}
            onCancel={close}
          />
        </>
      )}
    </section>
  )
}
