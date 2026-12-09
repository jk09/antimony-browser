import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

/** Where the page is, in window coordinates: the page area the page view is laid over. */
export function pageRect(): DOMRect | null {
  return document.querySelector('.page-area')?.getBoundingClientRect() ?? null
}

/**
 * The field of view: a card over the middle of the page, where the user is looking (the prompt,
 * or an approval). The page view sits above the chrome UI, so it is hidden while this is open and
 * `snapshot` (its last picture) takes its place, dimmed. A click outside the card closes it.
 */
export function FieldOfView({
  snapshot,
  label,
  role = 'dialog',
  onClose,
  children,
}: {
  snapshot: string | null
  label: string
  role?: 'dialog' | 'alertdialog'
  onClose: () => void
  children: ReactNode
}) {
  const [rect, setRect] = useState(pageRect)
  const card = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const update = () => setRect(pageRect())
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

  const style: CSSProperties = rect
    ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    : { inset: 0 }
  return (
    <div
      className="fov"
      role={role}
      aria-modal="true"
      aria-label={label}
      style={style}
      onPointerDown={(event) => {
        if (!card.current?.contains(event.target as Node)) onClose()
      }}
    >
      {snapshot && <img className="fov-page" src={snapshot} alt="" draggable={false} />}
      <div className="fov-dim" />
      <div ref={card} className="fov-card">
        {children}
      </div>
    </div>
  )
}
