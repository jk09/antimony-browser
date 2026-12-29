// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi } from '../../../app/renderer/fake-api'
import { FindBar } from './FindBar'

const box = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Find in page' })

function open(text = '') {
  const fake = fakeApi()
  render(<FindBar />)
  act(() => fake.emit.findOpen())
  if (text) fireEvent.change(box(), { target: { value: text } })
  return fake
}

describe('FindBar', () => {
  afterEach(cleanup)

  it('shows on Ctrl/Cmd+F with the keyboard in it, and searches while typing', () => {
    const { api, emit } = fakeApi()
    render(<FindBar />)
    expect(screen.queryByRole('search')).toBeNull()
    act(() => emit.findOpen())
    expect(document.activeElement).toBe(box())
    expect(api.find.search).not.toHaveBeenCalled()
    fireEvent.change(box(), { target: { value: 'cat' } })
    expect(api.find.search).toHaveBeenLastCalledWith('cat')
    act(() => emit.findResult({ matches: 5, active: 2 }))
    expect(screen.getByRole('status').textContent).toBe('2 of 5')
    // Emptied: nothing is counted, also if a late answer comes.
    fireEvent.change(box(), { target: { value: '' } })
    expect(api.find.search).toHaveBeenLastCalledWith('')
    act(() => emit.findResult({ matches: 5, active: 2 }))
    expect(screen.getByRole('status').textContent).toBe('')
  })

  it('steps with Enter, Shift+Enter and the buttons', () => {
    const { api, emit } = open('cat')
    const next = screen.getByRole<HTMLButtonElement>('button', { name: 'Next match' })
    expect(next.disabled).toBe(true)
    act(() => emit.findResult({ matches: 2, active: 1 }))
    fireEvent.keyDown(box(), { key: 'Enter' })
    fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true })
    fireEvent.click(next)
    fireEvent.click(screen.getByRole('button', { name: 'Previous match' }))
    expect(api.find.step.mock.calls.flat()).toEqual(['next', 'previous', 'next', 'previous'])
  })

  it('says when there is no match', () => {
    const { emit } = open('dog')
    act(() => emit.findResult({ matches: 0, active: 0 }))
    expect(screen.getByRole('status').textContent).toBe('No matches')
    expect(box().getAttribute('aria-invalid')).toBe('true')
  })

  it('closes on Escape and searches for the same text when opened again', () => {
    const { api, emit } = open('cat')
    act(() => emit.findResult({ matches: 2, active: 1 }))
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(api.find.close).toHaveBeenCalledOnce()
    expect(screen.queryByRole('search')).toBeNull()
    act(() => emit.findOpen())
    expect(box().value).toBe('cat')
    expect(box().selectionEnd).toBe(3)
    expect(screen.getByRole('status').textContent).toBe('')
    expect(api.find.search).toHaveBeenCalledTimes(2)
    expect(api.find.search).toHaveBeenLastCalledWith('cat')
  })

  it('only selects the text when Ctrl/Cmd+F is pressed again', () => {
    const { api, emit } = open('cat')
    box().setSelectionRange(3, 3)
    act(() => emit.findOpen())
    expect([box().selectionStart, box().selectionEnd]).toEqual([0, 3])
    expect(api.find.search).toHaveBeenCalledOnce()
  })

  it('goes away with the page, without asking main to close', () => {
    const { api, emit } = open('cat')
    act(() => emit.findClosed())
    expect(screen.queryByRole('search')).toBeNull()
    expect(api.find.close).not.toHaveBeenCalled()
  })
})
