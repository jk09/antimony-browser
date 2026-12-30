import { useEffect, useRef, useState } from 'react'
import type { NavigationState } from '../ipc'
import { problemText } from '../shared/problem-text'

const report = (reason: unknown) => console.error(reason)

/** The state of the page this window shows. */
function useNavigation(): NavigationState | null {
  const [state, setState] = useState<NavigationState | null>(null)
  useEffect(() => {
    let live = true
    const { navigation } = window.antimony
    navigation
      .state()
      .then((initial) => live && setState((current) => current ?? initial))
      .catch(report)
    const unsubscribe = navigation.onStateChanged(setState)
    return () => {
      live = false
      unsubscribe()
    }
  }, [])
  return state
}

/** In the page's place when it couldn't load or crashed: main hides the page view meanwhile. */
export function PageProblem() {
  const state = useNavigation()
  const retry = useRef<HTMLButtonElement>(null)
  const problem = state?.problem
  const shown = problem !== undefined && problem.kind !== 'unresponsive'
  useEffect(() => {
    // Main moves the keyboard here if the page had it; what is being typed elsewhere goes on.
    if (shown && document.activeElement === document.body) retry.current?.focus()
  }, [shown, problem?.url])
  if (!state || !shown) return null
  const { title, advice } = problemText(problem)
  const crashed = problem.kind === 'crashed'
  const { navigation } = window.antimony
  return (
    <section className="page-problem" role="alert">
      <h1>{title}</h1>
      <p>{advice}</p>
      <p className="page-problem-url">{problem.url}</p>
      <div className="page-problem-actions">
        <button
          ref={retry}
          type="button"
          className="primary"
          aria-disabled={state.loading}
          onClick={() => {
            if (!state.loading) navigation.retry().catch(report)
          }}
        >
          {state.loading ? 'Trying…' : crashed ? 'Reload page' : 'Try again'}
        </button>
        {state.canGoBack && (
          <button type="button" onClick={() => void navigation.back().catch(report)}>
            Go back
          </button>
        )}
      </div>
      {problem.error && <p className="page-problem-code">{problem.error}</p>}
    </section>
  )
}

/** The bar under a page that doesn't react to input; it stays in view, as it may come back. */
export function UnresponsiveBar() {
  const problem = useNavigation()?.problem
  if (problem?.kind !== 'unresponsive') return null
  const { title } = problemText(problem)
  const { navigation } = window.antimony
  return (
    <section className="page-stuck" role="alert">
      <span>{title}.</span>
      <button type="button" onClick={() => void navigation.wait().catch(report)}>
        Wait
      </button>
      <button type="button" onClick={() => void navigation.retry().catch(report)}>
        Reload page
      </button>
    </section>
  )
}
