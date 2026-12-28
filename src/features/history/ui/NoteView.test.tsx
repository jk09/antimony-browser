// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi } from '../../../app/renderer/fake-api'
import { AssistantPanel } from '../../prompt/ui/AssistantPanel'
import type { HistoryPage } from '../ipc'
import { NoteView } from './NoteView'

afterEach(cleanup)

const page: HistoryPage = {
  id: 1,
  url: 'https://www.sqlite.org/wal.html',
  title: 'Write-Ahead Logging',
  description: '',
  lastVisitAt: 0,
  visitCount: 1,
  dwellMs: 0,
  note: 'old',
  summary: null,
  hasScreenshot: false,
}

async function open(current: HistoryPage | null) {
  const fake = fakeApi()
  fake.api.history.current.mockResolvedValue(current as never)
  render(<AssistantPanel notice={<NoteView />} />)
  await act(async () => {})
  // Hidden before, the panel shows itself for the note.
  act(() => fake.emit.toggle())
  await act(async () => fake.emit.historyOpen({ note: true }))
  return fake
}

describe('NoteView', () => {
  it('edits the note of the current page (Ctrl/Cmd+D) without covering the page', async () => {
    const { api } = await open(page)
    const editor = screen.getByRole('textbox', { name: 'Note for this page' })
    expect((editor as HTMLTextAreaElement).value).toBe('old')
    fireEvent.change(editor, { target: { value: 'new note' } })
    fireEvent.keyDown(editor, { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(api.history.setNote).toHaveBeenCalledWith(1, 'new note'))
    expect(await screen.findByText('Bookmarked Write-Ahead Logging.')).toBeTruthy()
    expect(api.stacks.openSystemPage).not.toHaveBeenCalled()
  })

  it('closes with Escape, saving nothing, and gives the page the keyboard', async () => {
    const { api } = await open(page)
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Note for this page' }), {
      key: 'Escape',
    })
    expect(screen.queryByRole('region', { name: 'Note' })).toBeNull()
    expect(api.history.setNote).not.toHaveBeenCalled()
    expect(api.prompt.focusPage).toHaveBeenCalled()
  })

  it('says when the current page is not in history', async () => {
    await open(null)
    expect(screen.getByText(/isn’t in history/)).toBeTruthy()
  })
})
