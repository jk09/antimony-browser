// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeApi, idleState } from '../../../app/renderer/fake-api'
import type { AgentResult, AgentState } from '../../agent/ipc'
import type { StacksState } from '../../stacks/ipc'
import { badgeContent, LAST_LINE_MS } from './CornerBadge'
import { PromptHost } from './PromptHost'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})
beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))

const popup = () => screen.queryByRole('dialog', { name: 'Prompt' })
const box = () => screen.getByRole('textbox', { name: 'Prompt' }) as HTMLTextAreaElement

async function host(snapshot: string | null = null, options: Parameters<typeof fakeApi>[0] = {}) {
  const fake = fakeApi(options)
  fake.api.prompt.coverPage = vi.fn(async () => snapshot)
  // The badge needs a page area to sit in.
  const area = document.createElement('div')
  area.className = 'page-area'
  area.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 1000, bottom: 700, width: 1000, height: 700 }) as DOMRect
  document.body.append(area)
  render(<PromptHost />)
  await act(async () => {})
  return fake
}

describe('PromptHost', () => {
  it('opens the prompt over the page with its snapshot, the page covered and the prompt focused', async () => {
    const { api, emit } = await host('data:image/jpeg;base64,AAAA')
    expect(popup()).toBeNull()
    await act(async () => emit.open())
    expect(api.prompt.coverPage).toHaveBeenCalledOnce()
    expect(popup()!.querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,AAAA')
    expect(document.activeElement).toBe(box())
  })

  it('closes on Escape, on the shortcut again and on a click outside the card, uncovering the page', async () => {
    const { api, emit } = await host()
    await act(async () => emit.open())
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(popup()).toBeNull()
    expect(api.prompt.uncoverPage).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(api.prompt.focusPage).toHaveBeenCalledOnce())

    await act(async () => emit.open())
    await act(async () => emit.open())
    expect(popup()).toBeNull()
    expect(api.prompt.uncoverPage).toHaveBeenCalledTimes(2)

    await act(async () => emit.open())
    fireEvent.pointerDown(popup()!.querySelector('.fov-dim')!)
    expect(popup()).toBeNull()
    expect(api.prompt.uncoverPage).toHaveBeenCalledTimes(3)
  })

  it('shows the page again when closed before the snapshot arrived', async () => {
    const { api, emit } = await host()
    let resolve: (value: string | null) => void = () => {}
    api.prompt.coverPage = vi.fn(() => new Promise<string | null>((r) => (resolve = r)))
    act(() => emit.open())
    act(() => emit.open())
    await act(async () => resolve('data:image/jpeg;base64,AAAA'))
    expect(popup()).toBeNull()
    expect(api.prompt.uncoverPage).toHaveBeenCalledTimes(2)
  })

  it('runs a URL itself and closes; a command that did not run keeps the popup with its error', async () => {
    const { api, emit } = await host()
    await act(async () => emit.open())
    fireEvent.change(box(), { target: { value: 'example.com' } })
    fireEvent.keyDown(box(), { key: 'Enter' })
    await waitFor(() => expect(api.navigation.go).toHaveBeenCalledWith('https://example.com/'))
    expect(popup()).toBeNull()

    await act(async () => emit.open())
    fireEvent.change(box(), { target: { value: '/nosuchcommand' } })
    fireEvent.keyDown(box(), { key: 'Enter' })
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Unknown command'))
    expect(popup()).toBeTruthy()
    expect(box().value).toBe('/nosuchcommand')
  })

  it('sends a question and closes, giving the page the keys; a follow-up on a result page goes there', async () => {
    const stacks: StacksState = {
      current: { id: 'r', name: 'what', rows: [], activeId: null, result: 3 },
      stacks: [],
      recent: [],
    }
    const { api, emit } = await host(null, { stacks })
    await act(async () => emit.open())
    fireEvent.change(box(), { target: { value: 'and newer results?' } })
    fireEvent.keyDown(box(), { key: 'Enter' })
    await waitFor(() =>
      expect(api.agent.run).toHaveBeenCalledWith({
        text: 'and newer results?',
        attachments: [],
        resultId: 3,
      }),
    )
    expect(popup()).toBeNull()
    expect(api.prompt.focusPage).toHaveBeenCalled()
  })

  it('asks an approval in the popup, Allow focused, naming another stack; Escape denies', async () => {
    const { api, emit } = await host()
    act(() =>
      emit.state({
        ...idleState,
        status: 'awaiting-approval',
        approval: { description: 'Click button "Buy"', where: '@shop' },
      }),
    )
    const dialog = await screen.findByRole('alertdialog', { name: 'Approve action' })
    expect(api.prompt.coverPage).toHaveBeenCalledOnce()
    expect(dialog.textContent).toContain('Click button "Buy"')
    expect(dialog.textContent).toContain('On @shop')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Allow' }))
    // The shortcut doesn't dismiss an approval.
    act(() => emit.open())
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Allow for this run' }))
    expect(api.agent.approve).toHaveBeenCalledWith('allow-run')
    fireEvent.keyDown(screen.getByRole('button', { name: 'Allow' }), { key: 'Escape' })
    expect(api.agent.approve).toHaveBeenLastCalledWith('deny')
    act(() => emit.state({ ...idleState, status: 'running' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(api.prompt.uncoverPage).toHaveBeenCalledOnce()
  })
})

describe('CornerBadge', () => {
  const result = (id: number, status: AgentResult['status'], seen = false): AgentResult => ({
    id,
    title: `request ${id}`,
    status,
    seen,
    items: [],
  })
  const running = (resultId: number | null): AgentState => ({
    ...idleState,
    status: 'running',
    activity: {
      state: 'running',
      text: 'Reading the page…',
      request: 'sum it up',
      resultId,
      runId: 1,
    },
  })
  const on = (result?: number): StacksState => ({
    current: { id: 'x', name: 'x', rows: [], activeId: null, ...(result && { result }) },
    stacks: [],
    recent: [],
  })

  it('says what the active run does, with Stop; not on the result page it works for', () => {
    expect(badgeContent(running(null), on(), null)).toEqual({
      state: 'running',
      text: 'Reading the page…',
      action: { kind: 'stop', label: 'Stop' },
    })
    expect(badgeContent(running(2), on(), null)!.text).toBe('“sum it up” · Reading the page…')
    expect(badgeContent(running(2), on(2), null)).toBeNull()
  })

  it('says how many results are ready, until they are shown', () => {
    const one = { ...idleState, results: [result(1, 'ready')] }
    expect(badgeContent(one, on(), null)).toMatchObject({
      state: 'ready',
      text: expect.stringMatching(/^Result ready: “request 1” · (Ctrl\+J|⌘J)$/),
      action: { kind: 'open', label: 'Show' },
    })
    const two = { ...idleState, results: [result(1, 'ready'), result(2, 'error')] }
    expect(badgeContent(two, on(), null)!.text).toMatch(/^2 results ready/)
    expect(badgeContent({ ...idleState, results: [result(2, 'error')] }, on(), null)).toMatchObject(
      { state: 'error', text: expect.stringMatching(/^Failed: “request 2”/) },
    )
    expect(
      badgeContent({ ...idleState, results: [result(1, 'ready', true)] }, on(), null),
    ).toBeNull()
  })

  it('shows the last line of a run that stayed on its page, briefly', async () => {
    const { api, emit } = await host()
    act(() =>
      emit.state({
        ...idleState,
        activity: {
          state: 'done',
          text: 'Clicked “Reject all”',
          request: 'r',
          resultId: null,
          runId: 5,
        },
      }),
    )
    await waitFor(() =>
      expect(api.prompt.setBadge).toHaveBeenLastCalledWith(
        expect.objectContaining({ state: 'done', text: 'Clicked “Reject all”', action: null }),
      ),
    )
    const badge = api.prompt.setBadge.mock.lastCall![0]!
    // At the page area's bottom right.
    expect(badge.rect.x + badge.rect.width).toBe(988)
    expect(badge.rect.y + badge.rect.height).toBe(688)
    await act(async () => vi.advanceTimersByTime(LAST_LINE_MS + 10))
    expect(api.prompt.setBadge).toHaveBeenLastCalledWith(null)
  })

  it('shows the newest unseen result page on Ctrl/Cmd+J or a click on the badge, and stops a run', async () => {
    const stacks: StacksState = {
      current: null,
      stacks: [
        { id: 'a', name: 'a', rootTitle: '', pages: 1, audio: null, result: 1 },
        { id: 'b', name: 'b', rootTitle: '', pages: 1, audio: null, result: 2 },
      ],
      recent: [],
    }
    const { api, emit } = await host(null, { stacks })
    act(() => emit.state({ ...idleState, results: [result(1, 'ready'), result(2, 'ready')] }))
    act(() => emit.showResult())
    expect(api.stacks.switch).toHaveBeenLastCalledWith('b')
    act(() => emit.state({ ...idleState, results: [result(1, 'ready'), result(2, 'ready', true)] }))
    act(() => emit.badgeAction('open'))
    expect(api.stacks.switch).toHaveBeenLastCalledWith('a')
    act(() => emit.badgeAction('stop'))
    expect(api.agent.stop).toHaveBeenCalledOnce()
  })
})
