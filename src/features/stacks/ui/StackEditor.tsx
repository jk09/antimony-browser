import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useDismiss } from '../../../app/renderer/useDismiss'
import type { StackSummary } from '../ipc'
import { LookFields } from './LookPicker'
import { labelOf, namePreview } from './parts'

/**
 * Edits the name, colour and icon of the stack shown. It pops up from the name over the pages.
 * Colours and icons apply at once; the name with Enter or when the keyboard goes elsewhere, and
 * Escape leaves it as it was.
 */
export function StackEditor({
  stack,
  stacks,
  onClose,
  onDismiss,
}: {
  stack: StackSummary
  /** All of them: names are unique. */
  stacks: StackSummary[]
  /** Enter or Escape. */
  onClose: () => void
  /** Something elsewhere was used, which has the keyboard now. */
  onDismiss: () => void
}) {
  const api = window.antimony.stacks
  const popup = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const noteId = useId()
  /** What was typed; null until then, as the name may still change by itself. */
  const [typed, setTyped] = useState<string | null>(null)
  /** Closing takes the keyboard from the box too: that must not save what Escape gave up. */
  const done = useRef(false)
  const text = typed ?? stack.name
  const preview = namePreview(text, stack.id, stacks)
  useDismiss(popup, true, onDismiss, '.stack-switcher')
  useEffect(() => {
    input.current!.focus()
    input.current!.select()
  }, [])

  const report = (reason: unknown) => console.error(reason)
  const save = () => {
    if (done.current || typed === null || typed === stack.name || !preview) return
    api.rename(stack.id, typed).catch(report)
    setTyped(null)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key !== 'Escape' && event.key !== 'Enter') return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Enter') save()
    done.current = true
    onClose()
  }

  return (
    <div
      ref={popup}
      className="stack-editor"
      role="dialog"
      aria-label={`Edit tab ${labelOf(stack)}`}
      onKeyDown={onKeyDown}
    >
      <label className="stack-editor-name">
        <span>Name</span>
        <input
          ref={input}
          className="stack-search"
          aria-describedby={noteId}
          value={text}
          maxLength={200}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => setTyped(event.target.value)}
          onBlur={save}
        />
      </label>
      <p id={noteId} className="stack-editor-note">
        {typed === null || preview === stack.name
          ? 'Enter: done · Escape: cancel'
          : preview
            ? `Enter: ${preview} · Escape: cancel`
            : 'Use letters or digits · Escape: cancel'}
      </p>
      <LookFields
        stack={stack}
        onChange={(look) => void api.setLook(stack.id, look).catch(report)}
      />
    </div>
  )
}
