// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi } from './fake-api'
import { StackWindow } from './StackWindow'

describe('StackWindow', () => {
  const { innerWidth } = window
  afterEach(() => {
    cleanup()
    window.innerWidth = innerWidth
  })

  it('shows the pages, the page area and an assistant of its own, and titles the window', async () => {
    window.innerWidth = 1280
    const { api, emit } = fakeApi()
    render(<StackWindow />)
    await act(async () => {})
    expect(screen.getByRole('complementary', { name: 'Page list' })).toBeTruthy()
    expect(api.navigation.setInsets).toHaveBeenCalled()
    expect(screen.getByRole('complementary', { name: 'Assistant' })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: 'Prompt' })).toBeTruthy()
    const row = { id: 1, url: 'https://a.example/', title: 'Page A', depth: 0, last: true }
    act(() =>
      emit.stacks({
        current: { id: 's1', name: 'work', rows: [row], activeId: 1 },
        stacks: [],
        recent: ['s1'],
      }),
    )
    expect(document.title).toBe('Page A – work – Antimony')
  })

  it('leaves the panels to their shortcuts where they would take the page’s room', async () => {
    const panels = () => screen.queryAllByRole('complementary').map((panel) => panel.ariaLabel)
    const { emit } = fakeApi()
    window.innerWidth = 960
    render(<StackWindow />)
    await act(async () => {})
    expect(panels()).toEqual(['Assistant'])
    act(() => emit.stackCommand('toggle-panel'))
    expect(panels()).toEqual(['Page list', 'Assistant'])
    cleanup()
    window.innerWidth = 640
    render(<StackWindow />)
    await act(async () => {})
    expect(panels()).toEqual([])
  })

  it('shows the breadcrumbs in a narrow window too, and the list once it is asked for there', async () => {
    window.innerWidth = 640
    const { emit } = fakeApi()
    render(<StackWindow />)
    await act(async () => {})
    const panel = () => screen.queryByRole('complementary', { name: 'Page list' })
    const row = { id: 1, url: 'https://a.example/', title: 'Page A', depth: 0, last: true }
    const state = {
      current: { id: 's1', name: 'work', rows: [row], activeId: 1 },
      stacks: [],
      recent: ['s1'],
    }
    act(() => emit.stacks({ ...state, breadcrumbs: true }))
    expect(panel()).toBeTruthy()
    act(() => emit.stackCommand('toggle-panel'))
    expect(panel()).toBeNull()
    act(() => emit.stackCommand('toggle-panel'))
    expect(panel()).toBeTruthy()
    cleanup()

    // Switched in another window: the list would take the page's room. Switched here: it shows.
    const second = fakeApi()
    render(<StackWindow />)
    await act(async () => {})
    act(() => second.emit.stacks({ ...state, breadcrumbs: true }))
    act(() => second.emit.stacks(state))
    expect(panel()).toBeNull()
    act(() => second.emit.stacks({ ...state, breadcrumbs: true }))
    fireEvent.click(screen.getByRole('button', { name: 'Show pages as a list' }))
    expect(second.api.stacks.setBreadcrumbs).toHaveBeenCalledWith(false)
    act(() => second.emit.stacks(state))
    expect(panel()).toBeTruthy()
  })
})
