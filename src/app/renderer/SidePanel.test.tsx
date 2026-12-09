// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi } from '../../../app/renderer/fake-api'
import { AssistantPanel, clampWidth, DEFAULT_WIDTH, MAX_WIDTH, MIN_WIDTH } from './AssistantPanel'

afterEach(cleanup)

async function renderPanel() {
  const fake = fakeApi()
  render(<AssistantPanel overlay={<section aria-label="History">History</section>} />)
  await act(async () => {})
  return fake
}

const panel = () => screen.queryByRole('complementary', { name: 'Stacks' })

describe('AssistantPanel', () => {
  it('is hidden at start, so the page has the whole window, and has no prompt', async () => {
    const { emit } = await renderPanel()
    expect(panel()).toBeNull()
    act(() => emit.toggle())
    expect(panel()).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Prompt' })).toBeNull()
    expect(screen.getByTestId('page-info').textContent).toBe('New tab')
    expect(screen.getByRole('region', { name: 'History' })).toBeTruthy()
  })

  it('has no close button: it is only hidden', async () => {
    const { emit } = await renderPanel()
    act(() => emit.toggle())
    expect(screen.queryByRole('button', { name: /hide|close/i })).toBeNull()
  })

  it('toggles with Ctrl/Cmd+B: hiding focuses the page; Ctrl/Cmd+L leaves it alone', async () => {
    const { api, emit } = await renderPanel()
    act(() => emit.toggle())
    expect(panel()).toBeTruthy()
    expect(api.prompt.focusPage).not.toHaveBeenCalled()
    act(() => emit.open())
    expect(panel()).toBeTruthy()
    act(() => emit.toggle())
    expect(panel()).toBeNull()
    expect(api.prompt.focusPage).toHaveBeenCalledOnce()
  })

  it('toggles every time, even when toggles arrive before a render', async () => {
    const { emit } = await renderPanel()
    act(() => {
      emit.toggle()
      emit.toggle()
    })
    expect(panel()).toBeNull()
    act(() => {
      emit.toggle()
      emit.toggle()
      emit.toggle()
    })
    expect(panel()).toBeTruthy()
    act(() => emit.toggle())
    expect(panel()).toBeNull()
  })

  it('shows itself when history opens', async () => {
    const { emit } = await renderPanel()
    act(() => emit.historyOpen({ query: '' }))
    expect(panel()).toBeTruthy()
  })

  it('resizes with the arrow keys on its edge, within the limits', async () => {
    const { emit } = await renderPanel()
    act(() => emit.toggle())
    const edge = screen.getByRole('separator', { name: 'Resize panel' })
    expect(panel()!.style.flexBasis).toBe(`${DEFAULT_WIDTH}px`)
    fireEvent.keyDown(edge, { key: 'ArrowLeft' })
    expect(panel()!.style.flexBasis).toBe(`${DEFAULT_WIDTH + 16}px`)
    fireEvent.keyDown(edge, { key: 'ArrowRight' })
    fireEvent.keyDown(edge, { key: 'ArrowRight' })
    expect(edge.getAttribute('aria-valuenow')).toBe(String(DEFAULT_WIDTH - 16))
    for (let i = 0; i < 40; i++) fireEvent.keyDown(edge, { key: 'ArrowRight' })
    expect(panel()!.style.flexBasis).toBe(`${MIN_WIDTH}px`)
  })

  it('clamps widths to its limits', () => {
    expect(clampWidth(0)).toBe(MIN_WIDTH)
    expect(clampWidth(450.4)).toBe(450)
    expect(clampWidth(5000)).toBe(MAX_WIDTH)
  })
})
