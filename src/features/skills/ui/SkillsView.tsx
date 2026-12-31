import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { closedPage, followSystemPage } from '../../../shared/system-page'
import { promptCommands, type CommandInfo } from '../../prompt/ipc'
import type { Skill, SkillStep } from '../ipc'
import { paramLabel } from '../../../shared/macro-args'
import { resultKinds } from '../../../shared/result-kind'

const matches = (filter: string, name: string, description: string) => {
  const wanted = filter.trim().toLowerCase()
  return (
    !wanted || name.toLowerCase().includes(wanted) || description.toLowerCase().includes(wanted)
  )
}

/** A step as `tool {input}`, `{{param}}` placeholders marked. */
function Step({ step }: { step: SkillStep }) {
  const input = Object.keys(step.input).length > 0 ? ` ${JSON.stringify(step.input)}` : ''
  return (
    <code>
      <span className="skills-tool">{step.tool}</span>
      {input
        .split(/(\{\{\w+\}\})/)
        .map((part, index) => (index % 2 === 1 ? <mark key={index}>{part}</mark> : part))}
    </code>
  )
}

/** Whether running it does the same every time or asks the model. */
function ResultTag({ ai }: { ai: boolean | undefined }) {
  const kind = ai ? 'ai' : 'script'
  return (
    <span className={`result-kind ${kind}`} title={resultKinds[kind].meaning}>
      {resultKinds[kind].label}
    </span>
  )
}

function Script({ steps }: { steps: SkillStep[] }) {
  return (
    <ol className="skills-script" aria-label="Script">
      {steps.map((step, index) => (
        <li key={index}>
          <Step step={step} />
        </li>
      ))}
    </ol>
  )
}

function Command({ command }: { command: CommandInfo }) {
  return (
    <li className="skills-item">
      <div className="skills-name">
        <code>/{command.name}</code>
        <ResultTag ai={command.ai} />
        {command.usage && <span className="skills-usage">{command.usage}</span>}
      </div>
      <p>{command.description}</p>
    </li>
  )
}

/** What a script reads and may ask for, and its code. */
function Code({ code, reads, asks }: { code: string; reads: string[]; asks: string[] }) {
  return (
    <>
      <p className="skills-reads">
        Reads {reads.join(', ') || 'none of your data'}.
        {asks.length > 0 && ` May ask you to ${asks.join(', ')}.`}
      </p>
      <details className="skills-code">
        <summary>Show script</summary>
        <pre tabIndex={0}>{code}</pre>
      </details>
    </>
  )
}

function SkillItem({
  skill,
  onDelete,
  onRestore,
}: {
  skill: Skill
  onDelete?: () => void
  onRestore?: () => void
}) {
  return (
    <li className="skills-item">
      <div className="skills-name">
        <code>/{skill.name}</code>
        <ResultTag ai={skill.ai} />
        {skill.params.length > 0 && (
          <span className="skills-usage">{skill.params.map(paramLabel).join(' ')}</span>
        )}
        {skill.previous && onRestore && (
          <button
            type="button"
            aria-label={`Previous version of /${skill.name}`}
            title="Go back to the version before the last change; this one is kept in its place"
            onClick={onRestore}
          >
            Previous version
          </button>
        )}
        {onDelete && (
          <button type="button" aria-label={`Delete /${skill.name}`} onClick={onDelete}>
            Delete
          </button>
        )}
      </div>
      {skill.description && <p>{skill.description}</p>}
      {skill.params.length > 0 && (
        <dl className="skills-params">
          {skill.params.map((param) => (
            <div key={param.name}>
              <dt>{param.name}</dt>
              <dd>{param.hint || '–'}</dd>
            </div>
          ))}
        </dl>
      )}
      {skill.script ? (
        <Code code={skill.script.code} reads={skill.reads ?? []} asks={skill.asks ?? []} />
      ) : (
        <Script steps={skill.steps} />
      )}
    </li>
  )
}

/**
 * The skills page: every system /command, the built-in skills and the user's macros with the
 * steps they replay, over the page area (the page view is hidden meanwhile). Opened by
 * /skills, closed with × or Escape. Macros can be deleted here, not created or changed.
 */
export function SkillsView() {
  const api = window.antimony
  const [page, setPage] = useState(closedPage)
  const [skills, setSkills] = useState<Skill[]>([])
  const [filter, setFilter] = useState('')
  const [error, setError] = useState<string | null>(null)
  const field = useRef<HTMLInputElement>(null)

  useEffect(
    () =>
      api.skills.onOpen(() => {
        api.stacks.openSystemPage('skills').catch((reason: unknown) => console.error(reason))
        setError(null)
        api.skills
          .list()
          .then(setSkills)
          .catch((reason: unknown) => console.error(reason))
      }),
    [api],
  )
  useEffect(() => api.skills.onListChanged(setSkills), [api])
  useEffect(() => {
    if (page.shown) field.current?.focus()
  }, [page.shown, page.asked])

  useEffect(() => followSystemPage(api.stacks, 'skills', setPage, () => setFilter('')), [api])

  if (!page.open) return null

  const close = () => {
    api.stacks.closeSystemPage('skills').catch((reason: unknown) => console.error(reason))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    }
  }
  const change = (work: Promise<void>) => {
    setError(null)
    work.catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : String(reason))
    })
  }

  const commands = promptCommands.filter((c) => matches(filter, c.name, c.description))
  const shown = skills.filter((s) => matches(filter, s.name, s.description))
  const builtins = shown.filter((skill) => skill.builtin)
  const macros = shown.filter((skill) => !skill.builtin)
  const nothing = commands.length + shown.length === 0

  return (
    <section
      className="system-page skills-view"
      hidden={!page.shown}
      aria-label="Skills"
      onKeyDown={onKeyDown}
    >
      <header className="skills-header">
        <h2>Skills</h2>
        <button
          type="button"
          className="assistant-hide"
          aria-label="Close skills"
          title="Close skills (Esc)"
          onClick={close}
        >
          ×
        </button>
      </header>
      <input
        ref={field}
        type="search"
        className="skills-filter"
        aria-label="Filter commands and skills"
        placeholder="Filter by name or description"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      {error && (
        <p className="skills-notice error" role="alert">
          {error}
        </p>
      )}
      <p className="skills-notice">
        Type a name in the prompt to run it. Script: {resultKinds.script.meaning}. AI:{' '}
        {resultKinds.ai.meaning}.
      </p>
      {nothing && <p className="skills-notice">Nothing matches.</p>}
      <div className="skills-body">
        {(commands.length > 0 || builtins.length > 0) && (
          <section className="skills-group skills-system" aria-labelledby="skills-system">
            <h3 id="skills-system">System</h3>
            <ul className="skills-list">
              {commands.map((command) => (
                <Command key={command.name} command={command} />
              ))}
              {builtins.map((skill) => (
                <SkillItem key={skill.name} skill={skill} />
              ))}
            </ul>
          </section>
        )}
        {(macros.length > 0 || !filter.trim()) && (
          <section className="skills-group" aria-labelledby="skills-macros">
            <h3 id="skills-macros">Your macros</h3>
            {macros.length === 0 ? (
              <p className="skills-notice">
                No macros yet. Ask the assistant: “… and store it as /name”.
              </p>
            ) : (
              <ul className="skills-list">
                {macros.map((skill) => (
                  <SkillItem
                    key={skill.name}
                    skill={skill}
                    onDelete={() => change(api.skills.delete(skill.name))}
                    onRestore={() => change(api.skills.restorePrevious(skill.name))}
                  />
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </section>
  )
}
