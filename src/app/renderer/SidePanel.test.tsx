// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi } from './fake-api'
import { HistoryView } from '../../features/history/ui/HistoryView'
import { SidePanel, clampWidth, DEFAULT_WIDTH, MAX_WIDTH, MIN_WIDTH } from './SidePanel'

afterEach(cleanup)

async function renderPanel() {
  const fake = fakeApi()
  render(<SidePanel overlay={<section aria-label="History">History</section>} />)
  await act(async () => {})
  return fake
}

const panel = () => screen.queryByRole('complementary', { name: 'Stacks' })

describe('SidePanel', () => {
  it('shows the page title and URL in the panel header', async () => {
    const fake = fakeApi()
    render(<SidePanel />)
    expect(screen.getByTestId('page-info').textContent).toBe('New tab')
    act(() =>
      fake.emit.navigation({
        url: 'https://example.com/',
        title: 'Example Domain',
        loading: false,
        canGoBack: false,
        canGoForward: false,
      }),
    )
    const header = screen.getByTestId('page-info')
    expect(header.textContent).toContain('Example Domain')
    expect(header.textContent).toContain('https://example.com/')
  })

  it('shows the side panel when history opens', async () => {
    const fake = fakeApi()
    render(<SidePanel overlay={<HistoryView />} />)
    await act(async () => {})
    // The panel starts hidden.
    expect((screen.getByRole('complementary', { hidden: true }) as HTMLElement).hidden).toBe(true)
    act(() => fake.emit.historyOpen({}))
    expect((screen.getByRole('complementary') as HTMLElement).hidden).toBe(false)
    expect(screen.getByRole('region', { name: 'History' })).toBeTruthy()
  })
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
