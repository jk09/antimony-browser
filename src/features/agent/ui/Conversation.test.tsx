// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi, idleState } from '../../../app/renderer/fake-api'
import type { StacksState } from '../../stacks/ipc'
import type { AgentResult, ConversationItem } from '../ipc'
import { ActingFrame } from './ActingFrame'
import { Conversation } from './Conversation'
import { ResultView } from './ResultView'

afterEach(cleanup)

describe('Conversation', () => {
  it('renders nothing for an empty conversation', () => {
    fakeApi()
    const { container } = render(<Conversation items={[]} />)
    expect(container.textContent).toBe('')
  })

  it('lists linked pages with their summaries; a click loads the page in the page view', () => {
    const { api } = fakeApi()
    render(
      <Conversation
        items={[
          {
            kind: 'links',
            links: [
              {
                url: 'https://a.example/x',
                label: 'Page A',
                host: 'a.example',
                summary: 'About A.',
              },
              { url: 'https://b.example/', label: 'Page B', host: 'b.example', summary: null },
            ],
          },
        ]}
      />,
    )
    const link = screen.getByRole('link', { name: 'Page A' })
    expect(link.getAttribute('href')).toBe('https://a.example/x')
    const text = screen.getByRole('region', { name: 'Conversation' }).textContent
    expect(text).toContain('Linked pages')
    expect(text).toContain('a.example')
    expect(text).toContain('About A.')
    expect(text).toContain('No summary')
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    fireEvent(link, click)
    expect(click.defaultPrevented).toBe(true)
    expect(api.navigation.go).toHaveBeenCalledWith('https://a.example/x')
  })

  it('shows turns and tool steps, and no way to save a run by hand', () => {
    fakeApi()
    render(
      <Conversation
        items={[
          { kind: 'user', text: 'open news', attachments: [{ kind: 'image', name: 'a.png' }] },
          { kind: 'tool', tool: 'navigate', summary: 'Open news.example', status: 'ok' },
          {
            kind: 'tool',
            tool: 'click',
            summary: 'Click link',
            status: 'error',
            detail: 'Not found',
          },
          { kind: 'approval', description: 'Click link', decision: 'allow' },
          { kind: 'assistant', text: 'Here is the news.' },
        ]}
      />,
    )
    const text = screen.getByRole('region', { name: 'Conversation' }).textContent
    expect(text).toContain('open news')
    expect(text).toContain('a.png')
    expect(text).toContain('Open news.example')
    expect(text).toContain('Not found')
    expect(text).toContain('Allowed')
    expect(text).toContain('Here is the news.')
    // Macros are made by asking the assistant, not from a finished run; approvals are asked
    // in the prompt's field of view, not here.
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('follows new items unless scrolled up, and follows again on a new question', () => {
    fakeApi()
    let setItems: (items: ConversationItem[]) => void = () => {}
    function Host() {
      const [items, set] = useState<ConversationItem[]>([])
      setItems = set
      return <Conversation items={items} />
    }
    render(<Host />)
    const say = (text: string, kind: 'assistant' | 'user' = 'assistant'): ConversationItem =>
      kind === 'user' ? { kind, text, attachments: [] } : { kind, text }
    act(() => setItems([say('one')]))
    const list = screen.getByRole('list')
    let height = 1000
    Object.defineProperty(list, 'scrollHeight', { get: () => height })
    Object.defineProperty(list, 'clientHeight', { get: () => 200 })

    act(() => setItems([say('one'), say('two')]))
    expect(list.scrollTop).toBe(1000)

    list.scrollTop = 100
    fireEvent.scroll(list)
    height = 1200
    act(() => setItems([say('one'), say('two'), say('three')]))
    expect(list.scrollTop).toBe(100)

    height = 1400
    act(() => setItems([say('one'), say('two'), say('three'), say('q', 'user')]))
    expect(list.scrollTop).toBe(1400)
  })
})

describe('ResultView', () => {
  const result = (status: AgentResult['status']): AgentResult => ({
    id: 4,
    title: 'what does it conclude?',
    status,
    seen: false,
    items: [
      { kind: 'user', text: 'what does it conclude?', attachments: [] },
      ...(status === 'running' ? [] : [{ kind: 'assistant' as const, text: 'It holds.' }]),
    ],
  })
  const onResult: StacksState = {
    current: {
      id: 's1',
      name: 'what-does-it-conclude',
      rows: [{ id: 1, url: '', title: 'what does it conclude?', depth: 0, last: true }],
      activeId: 1,
      result: 4,
    },
    stacks: [],
    recent: [],
  }

  it('shows nothing unless the current stack is a result page', async () => {
    fakeApi({ stacks: { current: null, stacks: [], recent: [] } })
    const { container } = render(<ResultView />)
    await act(async () => {})
    expect(container.textContent).toBe('')
  })

  it('shows the request and its conversation, and loses its ready mark once ready', async () => {
    const { api, emit } = fakeApi({ stacks: onResult })
    render(<ResultView />)
    await act(async () => {})
    act(() => emit.state({ ...idleState, status: 'running', results: [result('running')] }))
    const view = screen.getByRole('region', { name: 'Result' })
    expect(view.textContent).toContain('what does it conclude?')
    expect(screen.getByRole('status').textContent).toBe('Working…')
    expect(api.agent.resultSeen).not.toHaveBeenCalled()
    act(() => emit.state({ ...idleState, results: [result('ready')] }))
    expect(view.textContent).toContain('It holds.')
    expect(screen.getByRole('status').textContent).toBe('Ready')
    expect(api.agent.resultSeen).toHaveBeenCalledWith(4)
  })
})

describe('ActingFrame', () => {
  it('frames the page while the assistant is acting', () => {
    const { emit } = fakeApi()
    render(<ActingFrame>page</ActingFrame>)
    const frame = screen.getByTestId('acting-frame')
    expect(frame.className).not.toContain('acting ')
    act(() => emit.state({ ...idleState, status: 'running' }))
    expect(frame.classList.contains('acting')).toBe(true)
  })
})
