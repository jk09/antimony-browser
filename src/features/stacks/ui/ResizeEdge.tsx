import type { KeyboardEvent, PointerEvent } from 'react'

const KEY_STEP = 16

/** Width limits in CSS pixels. */
export interface Limits {
  min: number
  max: number
}

/** A requested width within the limits, rounded to whole pixels. */
export const clampWidth = (requested: number, { min, max }: Limits): number =>
  Math.round(Math.min(max, Math.max(min, requested)))

/** The right edge of its parent element: dragging it, or ← →, sets the parent's width. */
export function ResizeEdge({
  label,
  width,
  limits,
  onResize,
}: {
  label: string
  width: number
  limits: Limits
  onResize: (width: number) => void
}) {
  const start = (event: PointerEvent<HTMLDivElement>) => {
    const handle = event.currentTarget
    const left = handle.parentElement?.getBoundingClientRect().left ?? 0
    handle.setPointerCapture(event.pointerId)
    const move = (moveEvent: globalThis.PointerEvent) =>
      onResize(clampWidth(moveEvent.clientX - left, limits))
    const up = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', up)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', up)
  }
  const byKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const delta = { ArrowRight: KEY_STEP, ArrowLeft: -KEY_STEP }[event.key]
    if (delta === undefined) return
    event.preventDefault()
    onResize(clampWidth(width + delta, limits))
  }
  return (
    <div
      className="stacks-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={limits.min}
      aria-valuemax={limits.max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={start}
      onKeyDown={byKey}
    />
  )
}
