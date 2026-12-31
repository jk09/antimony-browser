// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeApi } from '../../../app/renderer/fake-api'
import type { ScriptState } from '../ipc'
import { describeReads } from './describe'
import { ScriptEnded, ScriptLine } from './ScriptLine'

afterEach(cleanup)

const done: ScriptState = {
  title: 'Graph',
  status: 'done',
  reads: { bookmarks: 1, tabs: 4 },
  mayAsk: [],
  question: null,
  problem: null,
  ended: false,
}
async function show(state: ScriptState | null) {
  const fake = fakeApi()
  fake.api.scripts.code.mockResolvedValue('draw()')
  render(
    <>
      <ScriptLine />
      <ScriptEnded />
    </>,
  )
  await act(async () => fake.emit.script(state))
  return fake
}
const line = () => screen.queryByRole('region', { name: 'About this result' })

describe('the line above a script’s result', () => {
  it('is there only with a result, says what was read and shows the code', async () => {
    const { api, emit } = await show(null)
    expect(line()).toBeNull()
    await act(async () => emit.script(done))
    expect(line()!.textContent).toContain('From 1 bookmark, 4 open tabs')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Show script' })))
    expect(screen.getByLabelText('Script').textContent).toBe('draw()')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(api.scripts.runAgain).toHaveBeenCalledOnce()
    // Another result doesn't show the code of this one.
    await act(async () => emit.script({ ...done, title: 'Other' }))
    expect(screen.queryByLabelText('Script')).toBeNull()
  })

  it('asks for the changes a script wants, with the whole list, and allows them only after a moment', async () => {
    vi.useFakeTimers()
    try {
      const question = {
        id: 3,
        summary: 'close 1 tab',
        lines: ['Close the tab “news”'],
        closes: true,
      }
      const { api } = await show({ ...done, mayAsk: ['close tabs and pages'], question })
      expect(screen.getByRole('alert').textContent).toBe('This script wants to close 1 tab')
      expect(screen.getByRole('list', { name: 'Changes' }).textContent).toContain('“news”')
      expect(screen.getByText(/brought back/)).toBeTruthy()
      const allow = screen.getByRole<HTMLButtonElement>('button', { name: 'Allow' })
      expect(allow.disabled).toBe(true)
      act(() => void vi.advanceTimersByTime(1000))
      fireEvent.click(allow)
      expect(api.scripts.answer).toHaveBeenLastCalledWith(3, true)
      fireEvent.click(screen.getByRole('button', { name: 'Don’t allow' }))
      expect(api.scripts.answer).toHaveBeenLastCalledWith(3, false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('says what the script may ask for', async () => {
    await show({ ...done, mayAsk: ['close tabs and pages'] })
    expect(line()!.textContent).toContain('may ask to close tabs and pages')
  })

  it('says why there is no result once the script was ended', async () => {
    await show({ ...done, status: 'failed', ended: true, problem: { kind: 'stuck' } })
    expect(screen.getByRole('alert').textContent).toContain('stopped reacting')
  })
})

describe('describeReads', () => {
  const at = (day: string) => new Date(`${day}T12:00:00`).getTime()
  const visits = (first: string | null, last: string | null, cut = false) =>
    describeReads(
      { visits: { count: 612, first: first && at(first), last: last && at(last), cut } as never },
      at('2026-12-31'),
    )

  it('names the period and what is missing', () => {
    expect(visits('2026-12-24', '2026-12-31')).toMatch(
      /612 visits in your history \(.*24.* – .*31.*\)/,
    )
    expect(visits('2025-12-24', '2026-12-31')).toContain('2025')
    expect(visits('2026-12-31', '2026-12-31')).not.toContain('–')
    expect(visits('2026-01-01', '2026-12-31', true)).toContain('older ones are missing')
    expect(visits(null, null)).toBe('From 612 visits in your history')
    expect(describeReads({})).toBe('From none of your data')
  })
})
