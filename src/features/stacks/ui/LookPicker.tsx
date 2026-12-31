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

/** The colours and icons a stack can have; each choice applies at once. */
export function LookFields({
  stack,
  onChange,
}: {
  stack: StackSummary
  onChange: (look: { color: StackColor; icon: StackIconName | null }) => void
}) {
  const { icon: chosen, ...ofSite } = stack
  const site = stack.siteIcon ? 'icon of the site' : 'letter of the site'
  const id = useId()
  return (
    <div className="stack-look-fields">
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
              onChange={() => onChange({ color, icon: chosen ?? null })}
            />
            <StackBadge {...stack} color={color} />
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Icon</legend>
        <label title={site}>
          <input
            type="radio"
            className="visually-hidden"
            name={`${id}-icon`}
            aria-label={site}
            checked={chosen === undefined}
            onChange={() => onChange({ color: stack.color, icon: null })}
          />
          <StackBadge {...ofSite} />
        </label>
        {stackIcons.map((icon) => (
          <label key={icon} title={iconLabels[icon] ?? icon}>
            <input
              type="radio"
              className="visually-hidden"
              name={`${id}-icon`}
              aria-label={iconLabels[icon] ?? icon}
              checked={icon === chosen}
              onChange={() => onChange({ color: stack.color, icon })}
            />
            <StackBadge {...stack} icon={icon} />
          </label>
        ))}
      </fieldset>
    </div>
  )
}

/**
 * Chooses a stack's colour and icon; each choice applies at once. `left` and
 * `top` are where it would like to be in the overview; it moves to fit. `onClose(true)` when focus should go back to the row.
 */
export function LookPicker({
  stack,
  label,
  left,
  top,
  onChange,
  onClose,
}: {
  stack: StackSummary
  label: string
  left: number
  top: number
  onChange: (look: { color: StackColor; icon: StackIconName | null }) => void
  onClose: (refocus: boolean) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [fitted, setFitted] = useState({ left, top })
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })

  useLayoutEffect(() => {
    const { clientWidth = 0, clientHeight = 0 } = box.current?.parentElement ?? {}
    const { offsetWidth = 0, offsetHeight = 0 } = box.current ?? {}
    const fit = (at: number, size: number, room: number) =>
      Math.max(8, Math.min(at, room - size - 8))
    setFitted({
      left: fit(left, offsetWidth, clientWidth),
      top: fit(top, offsetHeight, clientHeight),
    })
  }, [left, top])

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
    if (event.key === 'Tab' && !event.ctrlKey) {
      // Between colour and icon; in the overview behind, Tab goes from card to card.
      event.preventDefault()
      event.stopPropagation()
      const checked = box.current?.querySelectorAll<HTMLElement>('input:checked') ?? []
      const group = document.activeElement?.closest('fieldset')
      Array.from(checked)
        .find((input) => input.closest('fieldset') !== group)
        ?.focus()
      return
    }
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
      style={fitted}
      onKeyDown={onKeyDown}
    >
      <LookFields stack={stack} onChange={onChange} />
    </div>
  )
}
