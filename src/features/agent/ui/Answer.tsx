import { Fragment, useMemo, type ReactNode } from 'react'
import type { Tokens } from 'marked'
import {
  linkRef,
  mentionIn,
  parseAnswer,
  plainText,
  splitMentions,
  type AnswerRef,
  type AnswerToken,
} from '../shared/answer'
import type { AnswerLinks } from './useAnswerLinks'

interface Context {
  links: AnswerLinks
  onCommand: ((command: string) => void) | undefined
}

/** Whether the words of a link already say which site it leads to. */
const saysHost = (label: string, host: string) =>
  label.toLowerCase().includes(host.replace(/^www\./, ''))

/** Something to click; only the words when what they name isn't open (any more). */
function RefLink({
  target,
  links,
  children,
  label,
}: {
  target: AnswerRef
  links: AnswerLinks
  children: ReactNode
  label: string
}) {
  const title = links.describe(target)
  if (title === null) return children
  if (target.kind !== 'url') {
    return (
      <button
        type="button"
        className="answer-link"
        title={title}
        disabled={links.busy}
        onClick={() => links.open(target)}
      >
        {children}
      </button>
    )
  }
  const { host } = new URL(target.url)
  return (
    <>
      <a
        className="answer-link"
        href={target.url}
        title={title}
        aria-disabled={links.busy || undefined}
        // The chrome UI never navigates itself: the page view loads the link.
        onClick={(event) => {
          event.preventDefault()
          if (!links.busy) links.open(target)
        }}
      >
        {children}
      </a>
      {/* The words come from the model, or from a web page through it: show where they lead. */}
      {!saysHost(label, host) && <span className="links-host"> · {host}</span>}
    </>
  )
}

function Mentions({ text, links }: { text: string; links: AnswerLinks }) {
  return splitMentions(text).map((part, index) =>
    typeof part === 'string' ? (
      part
    ) : (
      <RefLink key={index} target={part.ref} links={links} label={part.text}>
        {part.text}
      </RefLink>
    ),
  )
}

function Tokens({
  tokens,
  context,
  inLink = false,
}: {
  tokens: AnswerToken[]
  context: Context
  /** Inside a link: names in its words aren't links of their own. */
  inLink?: boolean
}) {
  return tokens.map((token, index) => (
    <Fragment key={index}>{draw(token, context, inLink)}</Fragment>
  ))
}

/**
 * One token as an element. A kind not listed here (HTML too) shows as the characters it was
 * written with, so nothing in an answer becomes markup by itself.
 */
function draw(token: AnswerToken, context: Context, inLink: boolean): ReactNode {
  const { links, onCommand } = context
  const inner = (tokens: AnswerToken[]) => (
    <Tokens tokens={tokens} context={context} inLink={inLink} />
  )
  switch (token.type) {
    case 'space':
    case 'def':
      return null
    case 'command':
      return onCommand ? (
        <button
          type="button"
          className="turn-command"
          title="Put this in the prompt"
          onClick={() => onCommand((token as Tokens.Generic)['text'] as string)}
        >
          {(token as Tokens.Generic)['text']}
        </button>
      ) : (
        <p>{(token as Tokens.Generic)['text']}</p>
      )
    case 'paragraph':
      return <p>{inner((token as Tokens.Paragraph).tokens)}</p>
    case 'heading': {
      const { depth, tokens } = token as Tokens.Heading
      const Heading = `h${Math.min(depth + 2, 6)}` as 'h3'
      return <Heading>{inner(tokens)}</Heading>
    }
    case 'blockquote':
      return <blockquote>{inner((token as Tokens.Blockquote).tokens)}</blockquote>
    case 'hr':
      return <hr />
    case 'list': {
      const { ordered, start, items } = token as Tokens.List
      const rows = items.map((item, index) => (
        <li key={index}>
          {item.task && (item.checked ? '☑ ' : '☐ ')}
          {inner(item.tokens)}
        </li>
      ))
      return ordered ? <ol start={start === '' ? 1 : start}>{rows}</ol> : <ul>{rows}</ul>
    }
    case 'table': {
      const { header, rows } = token as Tokens.Table
      return (
        <div className="answer-table">
          <table>
            <thead>
              <tr>
                {header.map((cell, index) => (
                  <th key={index}>{inner(cell.tokens)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index}>
                  {row.map((cell, column) => (
                    <td key={column}>{inner(cell.tokens)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    }
    case 'code':
      return (
        <pre>
          <code>{(token as Tokens.Code).text}</code>
        </pre>
      )
    case 'codespan': {
      const { text } = token as Tokens.Codespan
      const ref = inLink ? null : mentionIn(text)
      return ref ? (
        <RefLink target={ref} links={links} label={text}>
          {text}
        </RefLink>
      ) : (
        <code>{text}</code>
      )
    }
    case 'strong':
      return <strong>{inner((token as Tokens.Strong).tokens)}</strong>
    case 'em':
      return <em>{inner((token as Tokens.Em).tokens)}</em>
    case 'del':
      return <del>{inner((token as Tokens.Del).tokens)}</del>
    case 'br':
      return <br />
    case 'link':
    case 'image': {
      // An image is only its words, as a link: loading it would tell its site about the answer.
      const { href, text } = token as Tokens.Link | Tokens.Image
      const tokens = token.type === 'link' ? (token as Tokens.Link).tokens : []
      const label = tokens.length > 0 ? plainText(tokens) : text
      const words = tokens.length > 0 ? <Tokens tokens={tokens} context={context} inLink /> : label
      const ref = inLink ? null : linkRef(href, label)
      return ref ? (
        <RefLink target={ref} links={links} label={label}>
          {words || href}
        </RefLink>
      ) : (
        words
      )
    }
    case 'escape':
      return (token as Tokens.Escape).text
    case 'text': {
      const { tokens, text } = token as Tokens.Text
      if (tokens) return inner(tokens)
      return inLink ? text : <Mentions text={text} links={links} />
    }
    default:
      return token.raw
  }
}

/** The assistant's words, formatted; a line with only a command is a button that puts it in the prompt. */
export function Answer({
  text,
  links,
  onCommand,
}: {
  text: string
  links: AnswerLinks
  onCommand?: (command: string) => void
}) {
  const tokens = useMemo(() => parseAnswer(text), [text])
  return (
    <div className="answer">
      <Tokens tokens={tokens} context={{ links, onCommand }} />
    </div>
  )
}
