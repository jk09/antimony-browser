import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  stackColors,
  stackIcons,
  type StackColor,
  type StackIconName,
  type StackSummary,
} from '../ipc'
import { StackBadge } from './StackBadge'

const iconLabels: Partial<Record<StackIconName, string>> = {
  case: 'briefcase',
  chat: 'speech bubble',
  pin: 'map pin',
}

/**
 * Chooses a stack's colour and icon; each choice applies at once. It stays inside the panel, because
 * the page's view covers anything drawn over the page. `top` is where it would like to be in
 * the panel; it moves up to fit. `onClose(true)` when focus should go back to the row.
 */
export function LookPicker({
  stack,
  label,
  top,
  onChange,
  onClose,
}: {
  stack: StackSummary
  label: string
  top: number
  onChange: (look: { color: StackColor; icon: StackIconName }) => void
  onClose: (refocus: boolean) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const id = useId()
  const [fitted, setFitted] = useState(top)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })

  useLayoutEffect(() => {
    const room = box.current?.parentElement?.clientHeight ?? 0
    const height = box.current?.offsetHeight ?? 0
    setFitted(Math.max(8, Math.min(top, room - height - 8)))
  }, [top])

  useEffect(() => {
    box.current?.querySelector<HTMLElement>('input:checked')?.focus()
    const outside = (event: Event) => {
      if (event.target instanceof Node && box.current?.contains(event.target)) return
      // The badge that opened it closes it itself.
      if (event.target instanceof Element && event.target.closest('.stack-look')) return
      close.current(false)
    }
    // A click on the page blurs the window; no event reaches this document.
    const left = () => close.current(false)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    window.addEventListener('blur', left)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      window.removeEventListener('blur', left)
    }
  }, [])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' && event.key !== 'Enter') return
    event.preventDefault()
    event.stopPropagation()
    onClose(true)
  }

  return (
    <div
      ref={box}
      className="stack-look-picker"
      role="dialog"
      aria-label={`Colour and icon of ${label}`}
      style={{ top: fitted }}
      onKeyDown={onKeyDown}
    >
      <fieldset>
        <legend>Colour</legend>
        {stackColors.map((color) => (
          <label key={color} title={color}>
            <input
              type="radio"
              className="visually-hidden"
              name={`${id}-color`}
              aria-label={color}
              checked={color === stack.color}
              onChange={() => onChange({ color, icon: stack.icon })}
            />
            <StackBadge color={color} icon={stack.icon} />
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Icon</legend>
        {stackIcons.map((icon) => (
          <label key={icon} title={iconLabels[icon] ?? icon}>
            <input
              type="radio"
              className="visually-hidden"
              name={`${id}-icon`}
              aria-label={iconLabels[icon] ?? icon}
              checked={icon === stack.icon}
              onChange={() => onChange({ color: stack.color, icon })}
            />
            <StackBadge color={stack.color} icon={icon} />
          </label>
        ))}
      </fieldset>
    </div>
  )
}
