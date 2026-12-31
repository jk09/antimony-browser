import { useEffect, useState } from 'react'
import type { ScriptQuestion, ScriptState } from '../ipc'
import { describeProblem, describeReads } from './describe'

const report = (reason: unknown) => console.error(reason)

/** The result this window shows, or null. */
function useScript(): ScriptState | null {
  const [state, setState] = useState<ScriptState | null>(null)
  useEffect(() => {
    let live = true
    let told = false
    const { scripts } = window.antimony
    const unsubscribe = scripts.onStateChanged((next) => {
      told = true
      setState(next)
    })
    scripts
      .state()
      .then((initial) => live && !told && setState(initial))
      .catch(report)
    return () => {
      live = false
      unsubscribe()
    }
  }, [])
  return state
}

/** Shown a moment before it can be allowed, so a click meant for something else can't do it. */
const READ_MS = 700

/** The changes a script asks for. Part of the chrome UI, like the line: the script can't touch it. */
function Question({ question }: { question: ScriptQuestion }) {
  const [listed, setListed] = useState(true)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), READ_MS)
    return () => clearTimeout(timer)
  }, [])
  const answer = (allow: boolean) => {
    window.antimony.scripts.answer(question.id, allow).catch(report)
  }
  return (
    <div className="script-question" role="group" aria-label="The script asks">
      <div className="script-line-row">
        <span className="script-question-text" role="alert">
          This script wants to {question.summary}
        </span>
        <button type="button" aria-expanded={listed} onClick={() => setListed(!listed)}>
          {listed ? 'Hide list' : 'Show list'}
        </button>
        <button type="button" className="primary" disabled={!ready} onClick={() => answer(true)}>
          Allow
        </button>
        <button type="button" onClick={() => answer(false)}>
          Don’t allow
        </button>
      </div>
      {listed && (
        <ul className="script-question-list" tabIndex={0} aria-label="Changes">
          {question.lines.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      )}
      {question.closes && (
        <p className="script-question-note">
          What it closes can be brought back: type /history-tabs in the prompt.
        </p>
      )}
    </div>
  )
}

/**
 * The line above the result of a script: what the browser really handed out for it, and its code.
 * Part of the chrome UI, over the page area and never in it, so the script can't write or cover it.
 */
export function ScriptLine() {
  const state = useScript()
  const [code, setCode] = useState<string | null>(null)
  const title = state?.title
  // Another result, another script.
  const [shownFor, setShownFor] = useState(title)
  if (shownFor !== title) {
    setShownFor(title)
    setCode(null)
  }
  if (!state) return null
  const { scripts } = window.antimony
  const running = state.status === 'running'
  const toggle = () => {
    if (code !== null) return setCode(null)
    scripts.code().then(setCode).catch(report)
  }
  return (
    <section className="script-line" aria-label="About this result">
      <div className="script-line-row">
        <span className="result-kind ai" title="A script that the AI wrote made this result">
          Made by AI
        </span>
        <span className="script-line-text" role="status">
          {running && !state.question && state.reads.visits === undefined
            ? 'Running…'
            : describeReads(state.reads)}
          {!state.ended && state.problem && (
            <span className="script-line-problem"> · {describeProblem(state.problem)}</span>
          )}
          {!state.question && state.mayAsk.length > 0 && (
            <span className="script-line-asks" title={`May ask you to ${state.mayAsk.join(', ')}`}>
              {' '}
              · may ask to {state.mayAsk.join(', ')}
            </span>
          )}
        </span>
        <button type="button" aria-expanded={code !== null} onClick={toggle}>
          {code === null ? 'Show script' : 'Hide script'}
        </button>
        <button
          type="button"
          disabled={running}
          title="Make it again from your data as it is now, with the same script"
          onClick={() => scripts.runAgain().catch(report)}
        >
          Refresh
        </button>
      </div>
      {state.question && <Question key={state.question.id} question={state.question} />}
      {code !== null && (
        <pre className="script-line-code" tabIndex={0} aria-label="Script">
          {code}
        </pre>
      )}
    </section>
  )
}

/** In the result's place once its process has ended: main hides the view then. */
export function ScriptEnded() {
  const state = useScript()
  if (!state?.ended || !state.problem) return null
  return (
    <section className="page-problem" role="alert">
      <h1>There is no result to show</h1>
      <p>{describeProblem(state.problem)}</p>
      <div className="page-problem-actions">
        <button
          type="button"
          className="primary"
          onClick={() => window.antimony.scripts.runAgain().catch(report)}
        >
          Run again
        </button>
      </div>
    </section>
  )
}
