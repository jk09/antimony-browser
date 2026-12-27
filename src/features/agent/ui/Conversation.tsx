import { Fragment, useEffect, useRef } from 'react'
import type { ConversationItem, Decision } from '../ipc'
import { useAgentState } from './useAgentState'

const statusIcon = { running: '…', ok: '✓', error: '✕', denied: '⊘' } as const
const decisionText: Record<Decision | 'stopped', string> = {
  allow: 'Allowed',
  'allow-run': 'Allowed for this run',
  deny: 'Denied',
  stopped: 'Stopped',
}

function hangingIndent(line: string) {
  const indent = line.search(/\S|$/)
  return { paddingLeft: `${indent}ch`, textIndent: `-${indent}ch` }
}

/** A line that is only a command, such as `/note bread recipe`. */
const COMMAND_LINE = /^\s*(\/[a-z][\w-]*(?: .*)?)$/i

/** The assistant's words; a line with only a command is a button that puts it in the prompt. */
function Answer({ text, onCommand }: { text: string; onCommand?: (command: string) => void }) {
  if (!onCommand) return text
  return text.split('\n').map((line, index, lines) => {
    const command = COMMAND_LINE.exec(line)?.[1]?.trimEnd()
    return (
      <Fragment key={index}>
        {command ? (
          <button
            type="button"
            className="turn-command"
            title="Put this in the prompt"
            onClick={() => onCommand(command)}
          >
            {command}
          </button>
        ) : (
          line
        )}
        {index < lines.length - 1 && '\n'}
      </Fragment>
    )
  })
}

function Item({
  item,
  onCommand,
}: {
  item: ConversationItem
  onCommand?: (command: string) => void
}) {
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
      return (
        <li className="turn assistant">
          <Answer text={item.text} onCommand={onCommand} />
        </li>
      )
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
    case 'help':
      return (
        <li className="turn help">
          <pre role="region" aria-label="Help">
            {item.text.split('\n').map((line, index) => (
              // Wrapped lines keep the line's indent.
              <span key={index} style={hangingIndent(line)}>
                {`${line}\n`}
              </span>
            ))}
          </pre>
        </li>
      )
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
 * The assistant conversation, filling the assistant panel above the prompt, with approvals. It
 * follows new items unless the user has scrolled up; a new question follows again, and help is shown
 * from its start.
 */
export function Conversation({
  onCommand,
}: {
  /** Puts a command the assistant suggested in the prompt; the user runs it. */
  onCommand?: (command: string) => void
}) {
  const state = useAgentState()
  const list = useRef<HTMLOListElement>(null)
  const stick = useRef(true)
  const seen = useRef(0)
  const top = useRef(0)
  const items = state?.items ?? []
  const toEnd = (element: HTMLElement) => {
    element.scrollTop = element.scrollHeight
    top.current = element.scrollTop
  }

  useEffect(() => {
    const element = list.current
    if (!element) return
    const count = state?.items.length ?? 0
    const added = count > seen.current
    seen.current = count
    const newest = state?.items.at(-1)?.kind
    if (newest === 'user') stick.current = true
    // Help is longer than the panel: show it from its start.
    if (newest === 'help' && added && element.lastElementChild) {
      stick.current = false
      element.scrollTop +=
        element.lastElementChild.getBoundingClientRect().top - element.getBoundingClientRect().top
      return
    }
    if (stick.current) toEnd(element)
  }, [state])

  // The prompt below grows (suggestions, attachments): keep the newest item in view.
  const listed = state !== null && (state.items.length > 0 || state.approval !== null)
  useEffect(() => {
    const element = list.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      if (stick.current) toEnd(element)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [listed])

  if (!state || (items.length === 0 && !state.approval)) return null
  const decide = (decision: Decision) => {
    window.antimony.agent.approve(decision).catch((reason: unknown) => console.error(reason))
  }
  return (
    <section className="conversation" aria-label="Conversation">
      <ol
        ref={list}
        className="conversation-items"
        onScroll={(event) => {
          const element = event.currentTarget
          const distance = element.scrollHeight - element.scrollTop - element.clientHeight
          // Only scrolling up lets go: a list that just got shorter (the prompt below grew) or got
          // a new item is also away from its end, but the user didn't leave it.
          if (distance <= STICK_DISTANCE) stick.current = true
          else if (element.scrollTop < top.current) stick.current = false
          top.current = element.scrollTop
        }}
      >
        {items.map((item, index) => (
          <Item key={index} item={item} onCommand={onCommand} />
        ))}
      </ol>
      {state.approval && (
        <div
          className="approval"
          role="alertdialog"
          aria-label="Approve action"
          aria-live="assertive"
        >
          <p>
            The assistant wants to: <strong>{state.approval.description}</strong>
          </p>
          <div className="approval-buttons">
            <button type="button" onClick={() => decide('allow')} autoFocus>
              Allow
            </button>
            <button type="button" onClick={() => decide('allow-run')}>
              Allow for this run
            </button>
            <button type="button" onClick={() => decide('deny')}>
              Deny
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
