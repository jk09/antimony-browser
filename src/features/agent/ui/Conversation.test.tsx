// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi, idleState } from '../../../app/renderer/fake-api'
import type { StackPages } from '../../stacks/ipc'
import { ActingFrame } from './ActingFrame'
import { Conversation } from './Conversation'

afterEach(cleanup)

describe('Conversation', () => {
  it('renders nothing for an empty conversation', async () => {
    fakeApi()
    const { container } = render(<Conversation />)
    await act(async () => {})
    expect(container.textContent).toBe('')
  })

  it('turns a line that is only a command into a button for the prompt', async () => {
    const { emit } = fakeApi()
    const commands: string[] = []
    render(<Conversation onCommand={(command) => commands.push(command)} />)
    const text = 'Click this line:\n/note bread recipe\nOr see /history later. A path: /etc/hosts'
    act(() => emit.state({ ...idleState, items: [{ kind: 'assistant', text }] }))
    expect(screen.getByRole('listitem').textContent).toBe(text.replaceAll('\n', ''))
    fireEvent.click(screen.getByRole('button'))
    expect(commands).toEqual(['/note bread recipe'])
  })

  describe('answers', () => {
    const stackPages: StackPages[] = [
      {
        id: 's1',
        name: 'howse-peak',
        rootTitle: 'howse peak - Search',
        activeId: 1,
        rows: [
          {
            id: 1,
            ref: 'search',
            url: 'https://bing.example/?q=howse',
            title: 'howse peak - Search',
            depth: 0,
            last: true,
          },
          {
            id: 2,
            ref: 'the-tragedy',
            url: 'https://outside.example/tragedy',
            title: 'The Tragedy',
            depth: 1,
            last: true,
          },
        ],
      },
    ]
    const answer = async (text: string, status: 'idle' | 'running' = 'idle') => {
      const { api, emit } = fakeApi({ stackPages })
      render(<Conversation onCommand={() => {}} />)
      await act(async () =>
        emit.state({ ...idleState, status, items: [{ kind: 'assistant', text }] }),
      )
      return { api, emit, turn: document.querySelector('.turn.assistant')! }
    }

    it('formats Markdown', async () => {
      const { turn } = await answer(
        '## Found\n\n- **one**\n- *two*\n\n1. three\n\n| a | b |\n|---|---|\n| c | `d` |\n\n```\ncode\n```',
      )
      expect(turn.querySelector('h4')!.textContent).toBe('Found')
      expect(turn.querySelectorAll('ul > li')).toHaveLength(2)
      expect(turn.querySelector('strong')!.textContent).toBe('one')
      expect(turn.querySelector('ol > li')!.textContent).toBe('three')
      expect(turn.querySelector('td code')!.textContent).toBe('d')
      expect(turn.querySelector('pre')!.textContent).toBe('code')
      expect(turn.textContent).not.toMatch(/[*#|]/)
    })

    it('goes to the stacks and open pages it names', async () => {
      const { api } = await answer(
        '- **@howse-peak** and [the article](@howse-peak/the-tragedy)\n- [the same](https://outside.example/tragedy)',
      )
      await act(async () => fireEvent.click(screen.getByRole('button', { name: '@howse-peak' })))
      expect(api.stacks.switch).toHaveBeenCalledWith('s1')
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'the article' })))
      expect(api.stacks.openPage).toHaveBeenLastCalledWith('s1', 2)
      await act(async () => fireEvent.click(screen.getByRole('link', { name: 'the same' })))
      expect(api.stacks.openPage).toHaveBeenCalledTimes(2)
      expect(api.navigation.go).not.toHaveBeenCalled()
    })

    it('opens a page that is not open in the page view, and shows its site', async () => {
      const { api, turn } = await answer('[bank.example](https://other.example/x)')
      expect(turn.textContent).toBe('bank.example · other.example')
      const click = new MouseEvent('click', { bubbles: true, cancelable: true })
      await act(async () => fireEvent(screen.getByRole('link'), click))
      expect(click.defaultPrevented).toBe(true)
      expect(api.navigation.go).toHaveBeenCalledWith('https://other.example/x')
    })

    it('leaves names of what is not open as text, also once it closes', async () => {
      const { api, emit, turn } = await answer('@howse-peak, @gone and [x](@howse-peak/gone)')
      expect(screen.getAllByRole('button')).toHaveLength(1)
      api.stacks.pages.mockResolvedValue([])
      await act(async () => emit.stacks({ current: null, stacks: [], recent: [] }))
      expect(screen.queryByRole('button')).toBeNull()
      expect(turn.textContent).toBe('@howse-peak, @gone and x')
    })

    it('makes no element from HTML, loads no image and links no other scheme', async () => {
      const { turn } = await answer(
        '<img src="https://a.example/1.png"> <b>b</b>\n\n![pic](https://a.example/2.png) [run](javascript:alert(1)) [f](file:///etc/passwd)',
      )
      expect(turn.querySelector('img, b, [href^="javascript"], [href^="file"]')).toBeNull()
      expect(turn.textContent).toContain('<b>b</b>')
      expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['pic'])
    })

    it('waits with links while the assistant works', async () => {
      const { api } = await answer('@howse-peak [a](https://a.example/)', 'running')
      fireEvent.click(screen.getByRole('button'))
      await act(async () => fireEvent.click(screen.getByRole('link')))
      expect(api.stacks.switch).not.toHaveBeenCalled()
      expect(api.navigation.go).not.toHaveBeenCalled()
    })
  })

  it('shows help as a labelled block that keeps its lines', async () => {
    const { emit } = fakeApi()
    render(<Conversation />)
    const text = 'reload\n  Reload the page.'
    act(() => emit.state({ ...idleState, items: [{ kind: 'help', text }] }))
    expect(screen.getByRole('region', { name: 'Help' }).textContent).toBe(`${text}\n`)
  })

  it('lists linked pages with their summaries; a click loads the page in the page view', async () => {
    const { api, emit } = fakeApi()
    render(<Conversation />)
    act(() =>
      emit.state({
        ...idleState,
        items: [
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
        ],
      }),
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

  it('shows turns and tool steps, and no way to save a run by hand', async () => {
    const { emit } = fakeApi()
    render(<Conversation />)
    act(() =>
      emit.state({
        ...idleState,
        items: [
          { kind: 'user', text: 'open news', attachments: [{ kind: 'image', name: 'a.png' }] },
          { kind: 'tool', tool: 'navigate', summary: 'Open news.example', status: 'ok' },
          {
            kind: 'tool',
            tool: 'click',
            summary: 'Click link',
            status: 'error',
            detail: 'Not found',
          },
          { kind: 'assistant', text: 'Here is the news.' },
        ],
      }),
    )
    const text = screen.getByRole('region', { name: 'Conversation' }).textContent
    expect(text).toContain('open news')
    expect(text).toContain('a.png')
    expect(text).toContain('Open news.example')
    expect(text).toContain('Not found')
    expect(text).toContain('Here is the news.')
    // Macros are made by asking the assistant, not from a finished run.
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull()
  })

  it('asks for approval and sends the decision', async () => {
    const { api, emit } = fakeApi()
    render(<Conversation />)
    act(() =>
      emit.state({
        status: 'awaiting-approval',
        items: [{ kind: 'approval', description: 'Click button "Buy"', decision: null }],
        approval: { description: 'Click button "Buy"' },
      }),
    )
    const dialog = screen.getByRole('alertdialog', { name: 'Approve action' })
    expect(dialog.textContent).toContain('Click button "Buy"')
    fireEvent.click(screen.getByRole('button', { name: 'Deny' }))
    expect(api.agent.approve).toHaveBeenCalledWith('deny')
    fireEvent.click(screen.getByRole('button', { name: 'Allow for this run' }))
    expect(api.agent.approve).toHaveBeenCalledWith('allow-run')
  })
})

describe('ActingFrame', () => {
  it('frames the page while the assistant uses the browser, not while it only thinks', () => {
    const { emit } = fakeApi()
    render(<ActingFrame>page</ActingFrame>)
    const frame = screen.getByTestId('acting-frame')
    expect(frame.className).not.toContain('acting ')
    act(() => emit.state({ ...idleState, status: 'running' }))
    expect(frame.classList.contains('acting')).toBe(false)
    const item = { kind: 'tool' as const, tool: 'reload', summary: '', status: 'ok' as const }
    act(() => emit.state({ ...idleState, status: 'running', items: [item] }))
    expect(frame.classList.contains('acting')).toBe(true)
  })

  it('follows new items unless scrolled up, and follows again on a new question', async () => {
    const { emit } = fakeApi()
    render(<Conversation />)
    const say = (text: string, kind: 'assistant' | 'user' = 'assistant') =>
      kind === 'user' ? { kind, text, attachments: [] } : { kind, text }
    act(() => emit.state({ ...idleState, items: [say('one')] }))
    const list = screen.getByRole('list')
    let height = 1000
    Object.defineProperty(list, 'scrollHeight', { get: () => height })
    Object.defineProperty(list, 'clientHeight', { get: () => 200 })

    act(() => emit.state({ ...idleState, items: [say('one'), say('two')] }))
    expect(list.scrollTop).toBe(1000)

    list.scrollTop = 100
    fireEvent.scroll(list)
    height = 1200
    act(() => emit.state({ ...idleState, items: [say('one'), say('two'), say('three')] }))
    expect(list.scrollTop).toBe(100)

    height = 1400
    act(() =>
      emit.state({ ...idleState, items: [say('one'), say('two'), say('three'), say('q', 'user')] }),
    )
    expect(list.scrollTop).toBe(1400)
  })
})
