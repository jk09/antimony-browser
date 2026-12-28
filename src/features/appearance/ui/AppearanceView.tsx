import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { closedPage, followSystemPage } from '../../../shared/system-page'
import type { OpenRequest } from '../ipc'
import { ThemePicker } from './ThemePicker'

/**
 * The appearance page over the page area (the page view is hidden meanwhile), opened by
 * /settings theme or File → Appearance…; × or Escape closes it.
 */
export function AppearanceView() {
  const api = window.antimony
  const [request, setRequest] = useState<(OpenRequest & { id: number }) | null>(null)
  const [page, setPage] = useState(closedPage)
  const view = useRef<HTMLElement>(null)
  const next = useRef(0)

  useEffect(
    () =>
      api.appearance.onOpen((opened) => {
        setRequest({ ...opened, id: ++next.current })
        api.stacks.openSystemPage('appearance').catch((reason: unknown) => console.error(reason))
      }),
    [api],
  )
  useEffect(
    () => followSystemPage(api.stacks, 'appearance', setPage, () => setRequest(null)),
    [api],
  )
  useEffect(() => {
    if (page.shown) view.current?.focus()
  }, [page.shown, page.asked])

  if (!page.open) return null
  const close = () => {
    api.stacks.closeSystemPage('appearance').catch((reason: unknown) => console.error(reason))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    }
  }
  return (
    <section
      ref={view}
      className="system-page appearance-view"
      hidden={!page.shown}
      aria-label="Appearance"
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <header className="appearance-header">
        <h2>Theme</h2>
        <button
          type="button"
          className="assistant-hide"
          aria-label="Close appearance"
          title="Close appearance (Esc)"
          onClick={close}
        >
          ×
        </button>
      </header>
      <ThemePicker
        key={request?.id ?? 0}
        initialDescription={request?.description ?? ''}
        autoStart={(request?.description ?? '') !== ''}
      />
    </section>
  )
}
