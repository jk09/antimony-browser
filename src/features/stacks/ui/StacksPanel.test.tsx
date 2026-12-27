// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi } from '../../../app/renderer/fake-api'
import { clampWidth } from './ResizeEdge'
import { DEFAULT_WIDTH, PANEL_WIDTH, StacksPanel } from './StacksPanel'

afterEach(cleanup)

async function renderPanel() {
  const fake = fakeApi({
    stacks: {
      current: {
        id: 's1',
        name: 'page-1',
        rows: [{ id: 1, url: 'https://site.example/1', title: 'Page 1', depth: 0, last: true }],
        activeId: 1,
      },
      stacks: [
        {
          id: 's1',
          name: 'page-1',
          rootTitle: 'Page 1',
          pages: 1,
          audio: null,
          color: 'blue',
          icon: 'star',
        },
      ],
      recent: ['s1'],
    },
  })
  render(<StacksPanel />)
  await act(async () => {})
  return fake
}

const panel = () => screen.queryByRole('complementary', { name: 'Stacks' })

describe('StacksPanel', () => {
  it('toggles with Ctrl/Cmd+B every time, even when toggles arrive before a render', async () => {
    const { api, emit } = await renderPanel()
    expect(panel()).toBeTruthy()
    act(() => emit.stackCommand('toggle-panel'))
    expect(panel()).toBeNull()
    act(() => {
      emit.stackCommand('toggle-panel')
      emit.stackCommand('toggle-panel')
      emit.stackCommand('toggle-panel')
    })
    expect(panel()).toBeTruthy()
    // Focus was elsewhere: it stays there.
    expect(api.prompt.focusPage).not.toHaveBeenCalled()
  })

  it('gives focus to the page when hiding it with focus inside', async () => {
    const { api, emit } = await renderPanel()
    screen.getByRole('treeitem').focus()
    act(() => emit.stackCommand('toggle-panel'))
    expect(panel()).toBeNull()
    expect(api.prompt.focusPage).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(document.body)
  })

  it('shows itself on Ctrl/Cmd+E and focuses the active page; other shortcuts leave it hidden', async () => {
    const { api, emit } = await renderPanel()
    act(() => emit.stackCommand('toggle-panel'))
    act(() => emit.stackCommand('reload'))
    expect(api.navigation.reload).toHaveBeenCalledOnce()
    expect(panel()).toBeNull()
    act(() => emit.stackCommand('focus-tree'))
    expect(panel()).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('treeitem'))
  })

  it('resizes with the arrow keys on its edge, within the limits', async () => {
    await renderPanel()
    const edge = screen.getByRole('separator', { name: 'Resize stacks panel' })
    fireEvent.keyDown(edge, { key: 'ArrowRight' })
    expect(panel()!.style.flexBasis).toBe(`${DEFAULT_WIDTH + 16}px`)
    for (let i = 0; i < 40; i++) fireEvent.keyDown(edge, { key: 'ArrowLeft' })
    expect(edge.getAttribute('aria-valuenow')).toBe(String(PANEL_WIDTH.min))
    expect(clampWidth(5000, PANEL_WIDTH)).toBe(PANEL_WIDTH.max)
  })
})
