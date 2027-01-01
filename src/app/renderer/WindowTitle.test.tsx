// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi } from './fake-api'
import { WindowTitle } from './WindowTitle'

describe('WindowTitle', () => {
  afterEach(cleanup)

  it('names the page, its tab and the browser, leaving out what there isn’t', async () => {
    const { emit } = fakeApi()
    render(<WindowTitle />)
    await act(async () => {})
    expect(document.title).toBe('Antimony')
    const row = { id: 1, url: 'https://a.example/', title: 'Page A', depth: 0, last: true }
    const show = (name: string, title: string, id = 's1') =>
      act(() =>
        emit.stacks({
          current: { id, name, rows: [{ ...row, title }], activeId: 1 },
          stacks: [],
          recent: [id],
        }),
      )
    show('work', 'Page A')
    expect(document.title).toBe('Page A – work – Antimony')
    show('', 'Page A')
    expect(document.title).toBe('Page A – Antimony')
    show('system', 'History', 'system')
    expect(document.title).toBe('History – Antimony')
    show('', '')
    expect(document.title).toBe('https://a.example/ – Antimony')
  })
})
