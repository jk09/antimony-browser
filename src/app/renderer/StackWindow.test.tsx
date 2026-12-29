// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi } from './fake-api'
import { StackWindow } from './StackWindow'

describe('StackWindow', () => {
  afterEach(cleanup)

  it('shows the pages, the page area and an assistant of its own, and titles the window', async () => {
    const { api, emit } = fakeApi()
    render(<StackWindow />)
    await act(async () => {})
    expect(screen.getByRole('complementary', { name: 'Stacks' })).toBeTruthy()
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
})
