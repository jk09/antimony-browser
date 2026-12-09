import { useEffect, useRef } from 'react'
import type { ConversationItem, Decision } from '../ipc'

const statusIcon = { running: '…', ok: '✓', error: '✕', denied: '⊘' } as const
const decisionText: Record<Decision | 'stopped', string> = {
  allow: 'Allowed',
  'allow-run': 'Allowed for this run',
  deny: 'Denied',
  stopped: 'Stopped',
}

function Item({ item }: { item: ConversationItem }) {
  switch (item.kind) {
    case 'user':
      return (
        <li className="turn user">
          <span className="turn-text">{item.text || '(attachments only)'}</span>
          {item.attachments.length > 0 && (
            <span className="turn-attachments">
              {item.attachments
                .map((a) => (a.kind === 'image' ? `🖼 ${a.name}` : `📄 ${a.name}`))
                .join(' · ')}
            </span>
          )}
        </li>
      )
    case 'assistant':
      return <li className="turn assistant">{item.text}</li>
    case 'tool':
      return (
        <li className={`turn tool ${item.status}`} title={item.detail}>
          <span aria-label={item.status}>{statusIcon[item.status]}</span> {item.summary}
          {item.detail && item.status !== 'ok' && (
            <span className="turn-detail"> – {item.detail}</span>
          )}
        </li>
      )
    case 'approval':
      // While pending, the approval box below the list asks the question.
      if (item.decision === null) return null
      return (
        <li className="turn approval">
          Approve: {item.description}
          {item.decision && <span className="turn-detail"> – {decisionText[item.decision]}</span>}
        </li>
      )
    case 'error':
      return <li className="turn error">{item.message}</li>
    case 'notice':
      return <li className="turn notice">{item.text}</li>
    case 'links':
      return (
        <li className="turn links">
          <h3 className="links-title">Linked pages</h3>
          <ul>
            {item.links.map((link) => (
              <li key={link.url}>
                <a
                  href={link.url}
                  title={link.url}
                  // The chrome UI never navigates itself: the page view loads the link.
                  onClick={(event) => {
                    event.preventDefault()
                    void window.antimony.navigation.go(link.url)
                  }}
                >
                  {link.label}
                </a>
                <span className="links-host"> · {link.host}</span>
                <p className={link.summary === null ? 'links-summary none' : 'links-summary'}>
                  {link.summary ?? 'No summary (the page couldn’t be read).'}
                </p>
              </li>
            ))}
          </ul>
        </li>
      )
  }
}

/** How close to the bottom (px) still counts as "at the newest item". */
const STICK_DISTANCE = 24

/**
 * A conversation's items (a result page's): requests, steps, answers, link lists and errors. It
 * follows new items unless the user has scrolled up; a new request follows again. Approvals are
 * asked in the prompt's field of view, not here.
 */
export function Conversation({ items }: { items: ConversationItem[] }) {
  const list = useRef<HTMLOListElement>(null)
  const stick = useRef(true)

  useEffect(() => {
    const element = list.current
    if (!element) return
    if (items.at(-1)?.kind === 'user') stick.current = true
    if (stick.current) element.scrollTop = element.scrollHeight
  }, [items])

  if (items.length === 0) return null
  return (
    <section className="conversation" aria-label="Conversation">
      <ol
        ref={list}
        className="conversation-items"
        onScroll={(event) => {
          const element = event.currentTarget
          stick.current =
            element.scrollHeight - element.scrollTop - element.clientHeight <= STICK_DISTANCE
        }}
      >
        {items.map((item, index) => (
          <Item key={index} item={item} />
        ))}
      </ol>
    </section>
  )
}
