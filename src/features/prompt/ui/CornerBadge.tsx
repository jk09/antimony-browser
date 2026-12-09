import { useEffect, useMemo, useState } from 'react'
import type { AgentResult, AgentState } from '../../agent/ipc'
import type { StacksState } from '../../stacks/ipc'
import type { Badge } from '../ipc'
import { pageRect } from './FieldOfView'
import { useSubscription } from './useSubscription'

/** How long the last line of a run that stayed on its page is shown. */
export const LAST_LINE_MS = 4000
const HEIGHT = 26
const MARGIN = 12
const MAX_WIDTH = 360

export type BadgeContent = Pick<Badge, 'state' | 'text' | 'action'>

const isMac = () => typeof navigator !== 'undefined' && /Mac/.test(navigator.userAgent)
export const showResultKey = () => (isMac() ? '⌘J' : 'Ctrl+J')

const quoted = (text: string) => `“${text.length > 40 ? `${text.slice(0, 39)}…` : text}”`

/** Result pages ready (or failed) and not shown yet, newest first. */
export function unseenResults(agent: AgentState | null): AgentResult[] {
  return (agent?.results ?? []).filter((r) => r.status !== 'running' && !r.seen).reverse()
}

/**
 * What the corner badge says: the active run's step (with Stop), unless its result page is the
 * one shown; else the result pages ready to read; else, for `LAST_LINE_MS`, the last line of a
 * run that stayed on its page (`lastLineRun`: the run whose line may still show). Null: no badge.
 */
export function badgeContent(
  agent: AgentState | null,
  stacks: StacksState | null,
  lastLineRun: number | null,
): BadgeContent | null {
  const activity = agent?.activity ?? null
  const shownResult = stacks?.current?.result
  if (agent && agent.status !== 'idle' && activity?.state === 'running') {
    if (activity.resultId === null) {
      return { state: 'running', text: activity.text, action: { kind: 'stop', label: 'Stop' } }
    }
    if (activity.resultId !== shownResult) {
      return {
        state: 'running',
        text: `${quoted(activity.request)} · ${activity.text}`,
        action: { kind: 'stop', label: 'Stop' },
      }
    }
  }
  const unseen = unseenResults(agent).filter((result) => result.id !== shownResult)
  if (unseen.length > 0) {
    const failed = unseen[0]!.status === 'error'
    const what =
      unseen.length > 1
        ? `${unseen.length} results ready`
        : failed
          ? `Failed: ${quoted(unseen[0]!.title)}`
          : `Result ready: ${quoted(unseen[0]!.title)}`
    return {
      state: failed && unseen.length === 1 ? 'error' : 'ready',
      text: `${what} · ${showResultKey()}`,
      action: { kind: 'open', label: 'Show' },
    }
  }
  if (activity && activity.state !== 'running' && activity.runId === lastLineRun) {
    return { state: activity.state, text: activity.text, action: null }
  }
  return null
}

/** Rough width for the badge's text: it is one line, ellipsized past MAX_WIDTH. */
const widthFor = (content: BadgeContent) =>
  Math.min(MAX_WIDTH, 40 + content.text.length * 6.5 + (content.action ? 56 : 0))

function themeColors(): Badge['colors'] {
  const style = getComputedStyle(document.documentElement)
  const get = (name: string) => style.getPropertyValue(name).trim()
  return {
    bg: get('--card-bg'),
    fg: get('--text'),
    line: get('--card-border'),
    accent: get('--accent'),
    error: get('--error'),
  }
}

/**
 * The corner badge at the page area's bottom right, over the page (drawn by main, which this
 * tells what to show): the active run's step and Stop, "Result ready · Ctrl/Cmd+J" and Show, or
 * briefly the last line of a run that stayed on its page. Ctrl/Cmd+J and a click on it show the
 * newest result page not shown yet.
 */
export function CornerBadge() {
  const api = window.antimony
  const agent = useSubscription<AgentState>(api.agent.state, api.agent.onStateChanged)
  const stacks = useSubscription<StacksState>(api.stacks.state, api.stacks.onChanged)
  const [expired, setExpired] = useState<number | null>(null)
  const [size, setSize] = useState(0)

  // A run that ended on its page: its last line shows for a few seconds.
  const ended =
    agent?.status === 'idle' && agent.activity && agent.activity.state !== 'running'
      ? agent.activity.runId
      : null
  useEffect(() => {
    if (ended === null) return
    const timer = setTimeout(() => setExpired(ended), LAST_LINE_MS)
    return () => clearTimeout(timer)
  }, [ended])
  const lastLineRun = ended !== expired ? ended : null

  useEffect(() => {
    const onResize = () => setSize((n) => n + 1)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const content = useMemo(
    () => badgeContent(agent, stacks, lastLineRun),
    [agent, stacks, lastLineRun],
  )
  const key = content ? JSON.stringify(content) : null
  useEffect(() => {
    const area = pageRect()
    if (!content || !area || area.width < 120 || area.height < 60) {
      api.prompt.setBadge(null).catch((reason: unknown) => console.error(reason))
      return
    }
    const width = Math.min(widthFor(content), area.width - 2 * MARGIN)
    api.prompt
      .setBadge({
        ...content,
        rect: {
          x: Math.max(0, area.right - width - MARGIN),
          y: Math.max(0, area.bottom - HEIGHT - MARGIN),
          width,
          height: HEIGHT,
        },
        colors: themeColors(),
      })
      .catch((reason: unknown) => console.error(reason))
    // `key` stands for `content`; `size` re-places it after a resize.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key, size])

  // Ctrl/Cmd+J or a click on the badge: the newest result page not shown yet.
  useEffect(() => {
    const showNewest = () => {
      const result = unseenResults(agent)[0]
      const stack = result && stacks?.stacks.find((s) => s.result === result.id)
      if (stack) api.stacks.switch(stack.id).catch((reason: unknown) => console.error(reason))
    }
    const offShow = api.prompt.onShowResult(showNewest)
    const offAction = api.prompt.onBadgeAction((action) => {
      if (action === 'open') showNewest()
      else api.agent.stop().catch((reason: unknown) => console.error(reason))
    })
    return () => {
      offShow()
      offAction()
    }
  }, [api, agent, stacks])

  return null
}
