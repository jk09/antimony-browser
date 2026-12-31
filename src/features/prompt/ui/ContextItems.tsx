import type { Attachment } from '../../agent/ipc'
import { imageUrl } from './attachments'
import { fileIcon, pageIcon } from './icons'

const detail = (attachment: Attachment) =>
  attachment.kind === 'text' ? ` · ${attachment.text.split('\n').length} lines` : ''

/**
 * What the next request takes along, at the top of the prompt, each with a × to leave it out.
 * `current`: the name of the page on screen when the assistant may read it. It stays after a
 * request and follows the page, the others go with the request.
 */
export function ContextItems({
  current,
  attachments,
  onRemoveCurrent,
  onRemove,
  onPreview,
}: {
  current: string | null
  attachments: Attachment[]
  onRemoveCurrent: () => void
  onRemove: (index: number) => void
  onPreview: (index: number) => void
}) {
  if (current === null && attachments.length === 0) return null
  return (
    <ul className="prompt-context" aria-label="Context">
      {current !== null && (
        <li className="prompt-chip current">
          <span
            className="prompt-chip-open"
            title={`${current}\nThe assistant can read the page you have open and, with your approval, act on it, until you remove this`}
          >
            {pageIcon}
            <span className="prompt-chip-kind">This page</span>
            <span className="prompt-chip-text">{current}</span>
          </span>
          <button
            type="button"
            className="prompt-chip-remove"
            aria-label="Remove this page"
            title="Remove from the context"
            onClick={onRemoveCurrent}
          >
            ×
          </button>
        </li>
      )}
      {attachments.map((attachment, index) => (
        <li key={index} className="prompt-chip">
          <button
            type="button"
            className="prompt-chip-open"
            title={attachment.kind === 'page' ? attachment.url : attachment.name}
            aria-label={`Preview ${attachment.name}`}
            onClick={() => onPreview(index)}
          >
            {attachment.kind === 'image' ? (
              <img src={imageUrl(attachment)} alt="" />
            ) : attachment.kind === 'page' ? (
              pageIcon
            ) : (
              fileIcon
            )}
            <span className="prompt-chip-text">
              {attachment.name}
              {detail(attachment)}
            </span>
          </button>
          <button
            type="button"
            className="prompt-chip-remove"
            aria-label={`Remove ${attachment.name}`}
            title="Remove from the context"
            onClick={() => onRemove(index)}
          >
            ×
          </button>
        </li>
      ))}
    </ul>
  )
}
