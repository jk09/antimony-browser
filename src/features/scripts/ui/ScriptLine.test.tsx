// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi } from '../../../app/renderer/fake-api'
import type { ScriptState } from '../ipc'
import { describeReads } from './describe'
import { ScriptEnded, ScriptLine } from './ScriptLine'

afterEach(cleanup)

const done: ScriptState = {
  title: 'Graph',
  status: 'done',
  reads: { bookmarks: 1, tabs: 4 },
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
