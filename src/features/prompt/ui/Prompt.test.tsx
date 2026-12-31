// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { builtins, fakeApi, idleState } from '../../../app/renderer/fake-api'
import { promptCommands, type HistoryEntry } from '../ipc'
import { AssistantPanel } from './AssistantPanel'

afterEach(cleanup)

async function openPrompt(
  options: Parameters<typeof fakeApi>[0] = {},
  history: HistoryEntry[] = [],
) {
  const fake = fakeApi(options)
  fake.api.prompt.history.mockResolvedValue(history as never)
  render(<AssistantPanel />)
  // Let the initial state, settings and skills load.
  await act(async () => {})
  act(() => fake.emit.open())
  const box = screen.getByRole('textbox', { name: 'Prompt' }) as HTMLTextAreaElement
  return { ...fake, box }
}

const type = (box: HTMLTextAreaElement, value: string) =>
  fireEvent.change(box, { target: { value } })
const press = (box: HTMLTextAreaElement, key: string, extra: object = {}) =>
  fireEvent.keyDown(box, { key, ...extra })

describe('Prompt', () => {
  it('is shown and focused at start; Ctrl/Cmd+Alt+I refocuses and selects; Escape keeps it', async () => {
    const fake = fakeApi()
    render(<AssistantPanel />)
    await act(async () => {})
    const box = screen.getByRole('textbox', { name: 'Prompt' }) as HTMLTextAreaElement
    expect(document.activeElement).toBe(box)
    type(box, 'example')
    box.blur()
    act(() => fake.emit.open())
    expect(document.activeElement).toBe(box)
    expect(box.selectionEnd - box.selectionStart).toBe('example'.length)
    press(box, 'Escape')
    expect(screen.getByRole('textbox', { name: 'Prompt' })).toBe(box)
  })

  it('shows the page title and URL in the panel header', async () => {
    const fake = fakeApi()
    render(<AssistantPanel />)
    expect(screen.getByTestId('page-info').textContent).toBe('New tab')
    act(() =>
      fake.emit.navigation({
        url: 'https://example.com/',
        title: 'Example Domain',
        loading: false,
        canGoBack: false,
        canGoForward: false,
        zoom: 1,
        covered: false,
      }),
    )
    const header = screen.getByTestId('page-info')
    expect(header.textContent).toContain('Example Domain')
    expect(header.textContent).toContain('https://example.com/')
  })

  it('navigates to URLs without asking the model', async () => {
    const { api, box } = await openPrompt()
    type(box, 'example.com')
    press(box, 'Enter')
    await waitFor(() => expect(api.stacks.openAddress).toHaveBeenCalledWith('https://example.com/'))
    expect(api.agent.run).not.toHaveBeenCalled()
    expect(api.prompt.record).toHaveBeenCalledWith({ kind: 'url', text: 'https://example.com/' })
    expect(box.value).toBe('')
    expect(screen.getByRole('textbox', { name: 'Prompt' })).toBe(box)
  })

  it('sends other text to the assistant; Shift+Enter adds a line', async () => {
    const { api, box } = await openPrompt()
    type(box, 'summarize this page')
    press(box, 'Enter', { shiftKey: true })
    expect(api.agent.run).not.toHaveBeenCalled()
    press(box, 'Enter')
    await waitFor(() =>
      expect(api.agent.run).toHaveBeenCalledWith({ text: 'summarize this page', attachments: [] }),
    )
    expect(api.prompt.record).toHaveBeenCalledWith({ kind: 'query', text: 'summarize this page' })
    expect(box.value).toBe('')
  })

  const stacks = {
    current: null,
    stacks: [
      {
        id: 's1',
        name: 'hacker-news',
        rootTitle: 'Hacker News',
        pages: 3,
        audio: null,
        color: 'blue' as const,
        letter: 'S',
      },
      {
        id: 's2',
        name: 'rust-docs',
        rootTitle: 'Rust',
        pages: 2,
        audio: null,
        color: 'blue' as const,
        letter: 'S',
      },
    ],
    recent: ['s1', 's2'],
  }
  const row = (id: number, title: string, depth: number, last: boolean, ref: string) => ({
    id,
    url: `https://site.example/${ref}`,
    title,
    depth,
    last,
    ref,
  })
  const stackPages = [
    {
      id: 's1',
      name: 'hacker-news',
      rootTitle: 'Hacker News',
      activeId: 3,
      rows: [
        row(1, 'Hacker News', 0, true, 'hacker-news'),
        row(2, 'Kent Beck: Software Engineering', 1, false, 'kent-beck-software-engineering'),
        row(3, 'Comments', 1, true, 'comments'),
      ],
    },
    {
      id: 's2',
      name: 'rust-docs',
      rootTitle: 'Rust',
      activeId: 4,
      rows: [row(4, 'Rust', 0, false, 'rust'), row(5, 'The Book', 0, true, 'the-book')],
    },
  ]
  const optionNames = () =>
    within(screen.getByRole('listbox'))
      .getAllByRole('option')
      .map((option) => option.getAttribute('aria-label') ?? option.textContent)

  it('suggests stacks and their pages after @ as a tree; Tab completes, Ctrl+Tab doesn’t', async () => {
    const { box } = await openPrompt({ stacks, stackPages })
    type(box, '@')
    await waitFor(() => expect(optionNames()).toHaveLength(7))
    expect(optionNames()).toEqual([
      'Tab hacker-news, Hacker News · 3 pages',
      'Page Hacker News, site.example/hacker-news',
      'Page Kent Beck: Software Engineering, site.example/kent-beck-software-engineering',
      'Page Comments, site.example/comments, current page',
      'Tab rust-docs, Rust · 2 pages',
      'Page Rust, site.example/rust, current page',
      'Page The Book, site.example/the-book',
    ])
    const options = within(screen.getByRole('listbox')).getAllByRole('option')
    expect(options[0]!.className).toContain('prompt-suggestion-stack')
    expect(options[2]!.className).toContain('prompt-suggestion-page')
    expect(options[2]!.textContent).toBe(
      '├Kent Beck: Software Engineeringsite.example/kent-beck-software-engineering',
    )
    expect(options[3]!.textContent?.startsWith('└')).toBe(true)

    type(box, 'compare @ru')
    expect(optionNames()[0]).toBe('Tab rust-docs, Rust · 2 pages')
    // Ctrl+Tab switches stacks; it doesn't complete.
    press(box, 'Tab', { ctrlKey: true })
    expect(box.value).toBe('compare @ru')
    press(box, 'Tab')
    expect(box.value).toBe('compare @rust-docs ')
    // Tab only completes, even with nothing else typed.
    type(box, '@kent')
    press(box, 'Tab')
    expect(box.value).toBe('@hacker-news ')
  })

  it('goes to a stack or page in one click or Enter when only the @word is typed', async () => {
    const { api, box } = await openPrompt({ stacks, stackPages })
    type(box, '@hack')
    await waitFor(() => expect(optionNames()).toHaveLength(4))
    fireEvent.click(screen.getByRole('option', { name: /^Tab hacker-news/ }))
    await waitFor(() => expect(api.stacks.switch).toHaveBeenCalledWith('s1'))
    expect(api.stacks.switch).toHaveBeenCalledTimes(1)
    expect(api.prompt.record).toHaveBeenCalledWith({ kind: 'command', text: '@hacker-news' })
    expect(box.value).toBe('')
    expect(screen.queryByRole('listbox')).toBeNull()

    type(box, '@kent')
    await waitFor(() => screen.getByRole('option', { name: /^Page Kent Beck/ }))
    fireEvent.click(screen.getByRole('option', { name: /^Page Kent Beck/ }))
    await waitFor(() => expect(api.stacks.openPage).toHaveBeenCalledWith('s1', 2))
    expect(box.value).toBe('')

    // Enter on a selected page works like a click.
    type(box, '@rust-docs/book')
    press(box, 'ArrowDown')
    press(box, 'ArrowDown')
    press(box, 'Enter')
    await waitFor(() => expect(api.stacks.openPage).toHaveBeenCalledWith('s2', 5))
    expect(api.agent.run).not.toHaveBeenCalled()
  })

  it('inserts the reference when other text is typed, and attaches named stacks and pages', async () => {
    const { api, box } = await openPrompt({ stacks, stackPages })
    type(box, 'Mute all tabs in @hack')
    await waitFor(() => screen.getByRole('option', { name: /^Tab hacker-news/ }))
    fireEvent.click(screen.getByRole('option', { name: /^Tab hacker-news/ }))
    expect(box.value).toBe('Mute all tabs in @hacker-news ')
    type(box, 'summarize @kent')
    await waitFor(() => screen.getByRole('option', { name: /^Page Kent Beck/ }))
    fireEvent.click(screen.getByRole('option', { name: /^Page Kent Beck/ }))
    expect(box.value).toBe('summarize @hacker-news/kent-beck-software-engineering ')
    expect(api.stacks.switch).not.toHaveBeenCalled()
    expect(api.stacks.openPage).not.toHaveBeenCalled()

    type(box, 'compare @rust-docs with @hacker-news/comments and @unknown')
    press(box, 'Enter')
    await waitFor(() => expect(api.agent.run).toHaveBeenCalled())
    expect(api.stacks.outline.mock.calls).toEqual([['rust-docs'], ['hacker-news/comments']])
    expect(api.agent.run).toHaveBeenCalledWith({
      text: 'compare @rust-docs with @hacker-news/comments and @unknown',
      attachments: [
        { kind: 'text', name: '@rust-docs', text: 'Tab @rust-docs' },
        {
          kind: 'text',
          name: '@hacker-news/comments',
          text: 'Tab @hacker-news/comments',
        },
      ],
    })
  })

  it('goes to a typed @name or @name/ref on Enter', async () => {
    const { api, box } = await openPrompt({ stacks, stackPages })
    type(box, '@hacker-news')
    press(box, 'Enter')
    await waitFor(() => expect(api.stacks.switch).toHaveBeenCalledWith('s1'))
    type(box, '@rust-docs/the-book')
    press(box, 'Enter')
    await waitFor(() => expect(api.stacks.openPage).toHaveBeenCalledWith('s2', 5))
    expect(api.agent.run).not.toHaveBeenCalled()
    expect(box.value).toBe('')
  })

  it('scrolls long @ lists to the selected row and says how many more match', async () => {
    const scrolled: Element[] = []
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this)
    }
    try {
      const big = {
        id: 's1',
        name: 'hacker-news',
        rootTitle: 'Hacker News',
        activeId: null,
        rows: Array.from({ length: 250 }, (_, i) => row(i + 1, `Page ${i}`, 0, i === 249, `p${i}`)),
      }
      const { box } = await openPrompt({ stacks, stackPages: [big] })
      type(box, '@')
      await waitFor(() => expect(optionNames()).toHaveLength(201))
      expect(screen.getByText('⋯ 51 more – type to narrow')).toBeTruthy()
      press(box, 'ArrowUp')
      expect(scrolled.at(-1)?.getAttribute('aria-label')).toBe('Page Page 198, site.example/p198')
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })

  it('runs built-in skills and clears the input', async () => {
    const { api, box } = await openPrompt()
    type(box, '/reload')
    press(box, 'Enter')
    await waitFor(() => expect(api.skills.run).toHaveBeenCalledWith('reload', ''))
    expect(box.value).toBe('')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('/feedback sends the text and says where it went; it has no button of its own', async () => {
    const { api, box } = await openPrompt()
    expect(screen.queryByRole('button', { name: /feedback/i })).toBeNull()
    type(box, '/feedback ')
    press(box, 'Escape')
    press(box, 'Enter')
    await act(async () => {})
    expect(api.feedback.send).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('Type your feedback')

    type(box, '/feedback Tabs are great')
    press(box, 'Escape')
    press(box, 'Enter')
    await act(async () => {})
    expect(api.feedback.send).toHaveBeenCalledWith('Tabs are great')
    expect(screen.getByRole('status').textContent).toContain(
      'https://github.com/jk09/antimony-browser/issues/1',
    )

    api.feedback.send.mockResolvedValueOnce({ via: 'form', url: 'https://github.com/x' })
    type(box, '/feedback again')
    press(box, 'Escape')
    press(box, 'Enter')
    await act(async () => {})
    expect(screen.getByRole('status').textContent).toContain('new issue form opened')
  })

  it('reports unknown commands without calling anything', async () => {
    const { api, box } = await openPrompt()
    type(box, '/relaod')
    press(box, 'Enter')
    expect((await screen.findByRole('alert')).textContent).toMatch(/no command \/relaod.*\/reload/)
    expect(api.skills.run).not.toHaveBeenCalled()
    expect(api.agent.run).not.toHaveBeenCalled()
  })

  it('answers a tool name typed as a command with the command to use', async () => {
    const translate = { name: 'translate', description: '', params: [], steps: [], builtin: true }
    const { api, box } = await openPrompt({ skills: [...builtins, translate] })
    type(box, '/translate_page')
    press(box, 'Enter')
    expect((await screen.findByRole('alert')).textContent).toBe(
      'There is no command /translate_page. Did you mean /translate?',
    )
    type(box, '/histroy bread')
    press(box, 'Enter')
    fireEvent.click(await screen.findByRole('button', { name: '/history bread' }))
    await waitFor(() => expect(api.history.requestOpen).toHaveBeenCalledWith({ query: 'bread' }))
    expect(document.activeElement).toBe(box)
    expect(box.value).toBe('')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it("explains another browser's page instead of asking the model, but passes on a question", async () => {
    const { api, box } = await openPrompt()
    type(box, 'chrome://settings')
    press(box, 'Enter')
    expect((await screen.findByRole('status')).textContent).toContain('/settings')
    expect(api.agent.run).not.toHaveBeenCalled()
    const text = 'how to open an equivalent of chrome:// special pages'
    type(box, text)
    press(box, 'Enter')
    await waitFor(() => expect(api.agent.run).toHaveBeenCalledWith({ text, attachments: [] }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows examples while empty, and marks commands as Script or AI with a legend', async () => {
    const { box } = await openPrompt()
    expect(box.placeholder).toContain('wikipedia.org')
    expect(box.placeholder).toContain('/history bread')
    type(box, '/recal')
    expect((await screen.findAllByRole('option'))[0]!.textContent).toContain('AI')
    expect(screen.getByText(/which can vary/)).toBeTruthy()
    type(box, '/note')
    expect((await screen.findAllByRole('option'))[0]!.textContent).toContain('Script')
  })

  const openContext = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Add context' }))
    const menu = screen.getByRole('dialog', { name: 'Add context' })
    await act(async () => {})
    return within(menu)
  }
  const context = () =>
    within(screen.getByRole('list', { name: 'Context' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent)
  const onPage = {
    url: 'https://bread.example/',
    title: 'Bread',
    loading: false,
    canGoBack: false,
    canGoForward: false,
    zoom: 1,
    covered: false,
  }

  it('adds the page on screen with +, shows it at the top and removes it with its ×', async () => {
    const { api, box, emit } = await openPrompt()
    act(() => emit.navigation(onPage))
    expect(screen.queryByRole('list', { name: 'Context' })).toBeNull()
    fireEvent.click((await openContext()).getByRole('button', { name: 'This page' }))
    expect(api.agent.updateSettings).toHaveBeenLastCalledWith({ pageAccess: true })
    // Back in the input, so ↑ asks again.
    expect(document.activeElement).toBe(box)
    expect(screen.queryByRole('dialog')).toBeNull()

    act(() => emit.settings({ model: 'claude-sonnet-5-5', pageAccess: true, historyAccess: true }))
    expect(context()).toEqual(['This pageBread×'])
    fireEvent.click(screen.getByRole('button', { name: 'Remove this page' }))
    expect(api.agent.updateSettings).toHaveBeenLastCalledWith({ pageAccess: false })
  })

  it('adds other open pages with +, found by typing, and sends them with the request', async () => {
    const { api, box } = await openPrompt({ stacks, stackPages })
    const menu = await openContext()
    fireEvent.change(menu.getByRole('searchbox'), { target: { value: 'rust book' } })
    expect(menu.queryByRole('button', { name: 'Comments' })).toBeNull()
    fireEvent.click(menu.getByRole('button', { name: 'The Book' }))
    expect(context()).toEqual(['The Book×'])
    // It isn't offered twice.
    expect((await openContext()).queryByRole('button', { name: 'The Book' })).toBeNull()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(document.activeElement).toBe(box)

    type(box, 'what is it about?')
    press(box, 'Enter')
    await waitFor(() =>
      expect(api.agent.run).toHaveBeenCalledWith({
        text: 'what is it about?',
        attachments: [{ kind: 'page', name: 'The Book', url: 'https://site.example/the-book' }],
      }),
    )
    expect(screen.queryByRole('list', { name: 'Context' })).toBeNull()
  })

  it('takes dropped files, links and pages of a list, and leaves dropped text alone', async () => {
    const { api, emit } = await openPrompt()
    act(() => emit.navigation(onPage))
    const card = screen.getByRole('group', { name: 'Prompt' })
    const drop = (data: Record<string, string>, files: File[] = []) => {
      const dataTransfer = {
        files,
        types: [...Object.keys(data), ...(files.length > 0 ? ['Files'] : [])],
        getData: (name: string) => data[name] ?? '',
      }
      const over = fireEvent.dragOver(card, { dataTransfer })
      expect(card.classList.contains('dropping')).toBe(!over)
      const left = fireEvent.drop(card, { dataTransfer })
      expect(card.classList.contains('dropping')).toBe(false)
      return left
    }
    drop({ 'text/uri-list': 'https://www.a.example/x/' })
    drop({
      'application/x-antimony-page': JSON.stringify({ url: 'https://b.example/', title: 'B' }),
    })
    expect(context()).toEqual(['a.example/x×', 'B×'])
    drop({}, [
      new File(['one\ntwo'], 'notes.md'),
      new File(['%PDF'], 'paper.pdf', { type: 'application/pdf' }),
      new File([new Uint8Array([80, 75, 0, 255])], 'letter.docx'),
    ])
    expect((await screen.findByRole('alert')).textContent).toBe(
      'letter.docx: only images (PNG, JPEG, GIF, WebP), PDFs and text files',
    )
    expect(context()).toEqual(['a.example/x×', 'B×', 'notes.md · 2 lines×', 'paper.pdf×'])
    // The page on screen becomes "This page", which the assistant reads live.
    drop({ 'text/uri-list': 'https://bread.example/' })
    expect(api.agent.updateSettings).toHaveBeenLastCalledWith({ pageAccess: true })
    expect(context()).toHaveLength(4)
    expect(drop({ 'text/plain': 'words' })).toBe(true)
  })

  it('keeps the text of a command that did not run, so it can be completed or corrected', async () => {
    const { api, box } = await openPrompt({ skills: [...builtins, macro] })
    type(box, '/open-in')
    api.skills.run.mockResolvedValueOnce({ ok: false, error: 'Missing <url> <term>' } as never)
    press(box, 'Enter')
    expect((await screen.findByRole('alert')).textContent).toBe('Missing <url> <term>')
    expect(box.value).toBe('/open-in')
    type(box, '/relaod')
    press(box, 'Enter')
    await screen.findByText(/There is no command/)
    expect(box.value).toBe('/relaod')
  })

  it('suggests past URLs and runs the chosen one with ↓ and Enter', async () => {
    const { api, box } = await openPrompt({}, [
      { kind: 'url', text: 'https://www.github.com/jk09', at: 0 },
      { kind: 'query', text: 'what is new on github', at: 0 },
    ])
    await waitFor(() => expect(api.prompt.history).toHaveBeenCalled())
    type(box, 'git')
    const options = within(await screen.findByRole('listbox')).getAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual([
      expect.stringContaining('github.com/jk09'),
      expect.stringContaining('what is new on github'),
    ])
    press(box, 'ArrowDown')
    expect(options[0]!.getAttribute('aria-selected')).toBe('true')
    press(box, 'Enter')
    await waitFor(() =>
      expect(api.stacks.openAddress).toHaveBeenCalledWith('https://www.github.com/jk09'),
    )
  })

  it('suggests visited pages from browsing history by address prefix', async () => {
    const { api, box } = await openPrompt()
    api.history.suggest.mockResolvedValue([
      { url: 'https://en.wikipedia.org/wiki/SQLite', title: 'SQLite – Wikipedia' },
    ] as never)
    type(box, 'wiki')
    const options = within(await screen.findByRole('listbox')).getAllByRole('option')
    expect(api.history.suggest).toHaveBeenLastCalledWith('wiki')
    expect(options.map((option) => option.textContent)).toEqual([
      expect.stringContaining('SQLite – Wikipedia'),
    ])
    fireEvent.click(options[0]!)
    await waitFor(() =>
      expect(api.stacks.openAddress).toHaveBeenCalledWith('https://en.wikipedia.org/wiki/SQLite'),
    )
    api.history.suggest.mockClear()
    type(box, '/hist')
    type(box, 'what is sqlite')
    expect(api.history.suggest).not.toHaveBeenCalled()
  })

  it('/help asks for the help without the model and suggests tool, command and skill names', async () => {
    const { api, box } = await openPrompt()
    type(box, '/help search')
    expect(optionNames()).toEqual([expect.stringContaining('/help search_history')])
    type(box, '/help re')
    expect(optionNames().filter((name) => name?.includes('/help reload'))).toHaveLength(1)
    type(box, '/help search_history')
    press(box, 'Enter')
    await waitFor(() => expect(api.agent.help).toHaveBeenCalledWith('search_history'))
    type(box, '/help')
    press(box, 'Enter')
    await waitFor(() => expect(api.agent.help).toHaveBeenCalledWith(''))
    expect(api.agent.run).not.toHaveBeenCalled()
  })

  it('/history opens the history view, /skills the skills page; /note notes the current page', async () => {
    const { api, box } = await openPrompt()
    type(box, '/history sqlite wal')
    press(box, 'Enter')
    await waitFor(() =>
      expect(api.history.requestOpen).toHaveBeenCalledWith({ query: 'sqlite wal' }),
    )

    type(box, '/skills')
    press(box, 'Enter')
    await waitFor(() => expect(api.skills.requestOpen).toHaveBeenCalled())

    type(box, '/recall show all pages about lions')
    press(box, 'Enter')
    await waitFor(() =>
      expect(api.history.requestRecall).toHaveBeenCalledWith('show all pages about lions'),
    )

    type(box, '/history-map')
    press(box, 'Enter')
    await waitFor(() => expect(api.history.requestMap).toHaveBeenCalled())

    // Its name before tabs were called tabs.
    for (const name of ['history-tabs', 'history-stacks']) {
      type(box, `/${name} lions of ${name}`)
      press(box, 'Enter')
      await waitFor(() =>
        expect(api.stacks.requestHistory).toHaveBeenCalledWith(`lions of ${name}`),
      )
    }

    type(box, '/viewer')
    press(box, 'Enter')
    await waitFor(() => expect(api.viewer.toggle).toHaveBeenCalled())

    api.history.current.mockResolvedValue({
      id: 7,
      url: 'https://example.com/',
      title: 'Example',
    } as never)
    type(box, '/note compare with Postgres')
    press(box, 'Enter')
    await waitFor(() =>
      expect(api.history.setNote).toHaveBeenCalledWith(7, 'compare with Postgres'),
    )
    expect(
      await screen.findByText(
        'Bookmarked Example with your note. /history lists it under Bookmarks.',
      ),
    ).toBeTruthy()

    type(box, '/note clear')
    press(box, 'Enter')
    await waitFor(() => expect(api.history.setNote).toHaveBeenLastCalledWith(7, null))

    type(box, '/history-summaries on')
    press(box, 'Enter')
    await waitFor(() =>
      expect(api.history.updateSettings).toHaveBeenCalledWith({ summaries: true }),
    )
    type(box, '/history-topics off')
    press(box, 'Enter')
    await waitFor(() => expect(api.history.updateSettings).toHaveBeenCalledWith({ topics: false }))

    type(box, '/history-clear everything')
    press(box, 'Enter')
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(api.history.clear).not.toHaveBeenCalled()
    type(box, '/history-clear')
    press(box, 'Enter')
    await waitFor(() => expect(api.history.clear).toHaveBeenCalledWith(false))
  })

  it('suggests commands and skills after /, and Tab fills one in', async () => {
    const skills = [
      ...builtins,
      {
        name: 'dash',
        description: 'Team dashboard',
        params: [{ name: 'team', hint: 'team name' }],
        steps: [],
        builtin: false,
      },
    ]
    const { box } = await openPrompt({ skills })
    type(box, '/da')
    const [first] = within(await screen.findByRole('listbox')).getAllByRole('option')
    expect(first!.textContent).toContain('/dash <team>')
    press(box, 'Tab')
    expect(box.value).toBe('/dash ')
  })

  it('lists every command after a bare /, your macros first, and says how many more match a name', async () => {
    const extra = Array.from({ length: 10 }, (_, index) => ({
      ...macro,
      name: `zz-${index}`,
    }))
    const { box } = await openPrompt({ skills: [...builtins, ...extra, macro] })
    type(box, '/')
    const options = within(await screen.findByRole('listbox')).getAllByRole('option')
    expect(options[0]!.textContent).toContain('/open-in')
    expect(options.length).toBeGreaterThan(promptCommands.length + extra.length)
    expect(screen.queryByText(/more – type to narrow/)).toBeNull()
    type(box, '/zz')
    expect(screen.getByText('⋯ 2 more – type to narrow')).toBeTruthy()
    type(box, '/open')
    expect(screen.queryByText(/more – type to narrow/)).toBeNull()
  })

  const macro = {
    name: 'open-in',
    description: 'Open a page and search it',
    params: [
      { name: 'url', hint: 'page or @tab' },
      { name: 'term', hint: 'search term' },
    ],
    steps: [],
    builtin: false,
  }

  it('shows a faint hint of the macro arguments still to type', async () => {
    const { box } = await openPrompt({ skills: [...builtins, macro] })
    const hint = () => screen.queryByTestId('prompt-hint')?.textContent ?? ''
    type(box, '/open-in')
    expect(hint()).toBe('/open-in <url: page or @tab> <term: search term>')
    expect(box.getAttribute('aria-description')).toBe(
      'Arguments: <url: page or @tab> <term: search term>',
    )
    type(box, '/open-in x')
    expect(hint()).toBe('/open-in x <term: search term>')
    type(box, '/open-in x y z')
    expect(hint()).toBe('')
    type(box, '/reload')
    expect(hint()).toBe('')
  })

  it('suggests @ stacks and pages for macro arguments and runs it with their URLs', async () => {
    const { api, box } = await openPrompt({ skills: [...builtins, macro], stacks, stackPages })
    type(box, '/open-in @rust')
    await waitFor(() => expect(optionNames()).toContain('Tab rust-docs, Rust · 2 pages'))
    type(box, '/open-in @hacker-news/comments electron apps')
    expect(screen.queryByRole('listbox')).toBeNull()
    press(box, 'Enter')
    await waitFor(() =>
      expect(api.skills.run).toHaveBeenCalledWith(
        'open-in',
        'https://site.example/comments electron apps',
      ),
    )
    type(box, '/open-in @rust-docs @nobody')
    press(box, 'Enter')
    await waitFor(() =>
      expect(api.skills.run).toHaveBeenCalledWith('open-in', 'https://site.example/rust @nobody'),
    )
  })

  it("doesn't suggest @ in built-in commands' arguments", async () => {
    const { box } = await openPrompt({ stacks, stackPages })
    type(box, '/history @ru')
    await act(async () => {})
    const options = screen.queryAllByRole('option').map((option) => option.textContent ?? '')
    expect(options.some((text) => text.includes('Tab rust-docs'))).toBe(false)
  })

  it('/menu suggests menu items level by level and runs the chosen one', async () => {
    const menu = [
      {
        name: 'view',
        label: 'View',
        enabled: true,
        children: [
          { name: 'zoom-in', label: 'Zoom In', accelerator: 'Ctrl+Plus', enabled: true },
          { name: 'locked', label: 'Locked', enabled: false },
        ],
      },
    ]
    const { api, box } = await openPrompt({ menu })
    type(box, '/men')
    expect(within(await screen.findByRole('listbox')).getByRole('option').textContent).toContain(
      '/menu <menu> <item>',
    )
    press(box, 'Tab')
    expect(box.value).toBe('/menu ')
    type(box, '/menu v')
    press(box, 'Tab')
    expect(box.value).toBe('/menu view ')
    type(box, '/menu view ')
    const options = within(screen.getByRole('listbox')).getAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual([
      '↳View › Zoom InCtrl+PlusScript',
      '↳View › LockedDisabledScript',
    ])
    press(box, 'ArrowDown')
    press(box, 'Enter')
    await waitFor(() => expect(api.menu.run).toHaveBeenCalledWith(['view', 'zoom-in']))
    expect(box.value).toBe('')
  })

  it('/menu shows why an item can’t run, and lists the menus on its own', async () => {
    const { api, box } = await openPrompt({
      menu: [{ name: 'file', label: 'File', enabled: true, children: [] }],
    })
    api.menu.run.mockResolvedValueOnce({ ok: false, error: 'No “x” among the menus.' })
    type(box, '/menu x')
    press(box, 'Enter')
    expect((await screen.findByRole('alert')).textContent).toBe('No “x” among the menus.')
    type(box, '/menu')
    press(box, 'Enter')
    expect((await screen.findByRole('status')).textContent).toBe('Pick a menu: /menu file.')
  })

  it('steps back through history with ↑ on an empty prompt', async () => {
    const { box, api } = await openPrompt({}, [
      { kind: 'query', text: 'newest', at: 2 },
      { kind: 'url', text: 'https://older.example/', at: 1 },
    ])
    await waitFor(() => expect(api.prompt.history).toHaveBeenCalled())
    await act(async () => {})
    press(box, 'ArrowUp')
    expect(box.value).toBe('newest')
    press(box, 'ArrowUp')
    expect(box.value).toBe('https://older.example/')
    press(box, 'ArrowDown')
    expect(box.value).toBe('newest')
  })

  it('turns pasted images into chips and sends them with the query', async () => {
    const { api, box } = await openPrompt()
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'shot.png', { type: 'image/png' })
    fireEvent.paste(box, { clipboardData: { files: [file], getData: () => '' } })
    expect(await screen.findByRole('button', { name: 'Preview shot.png' })).toBeTruthy()
    // With an attachment, even URL-like text is a question about it.
    type(box, 'example.com')
    press(box, 'Enter')
    await waitFor(() => expect(api.agent.run).toHaveBeenCalled())
    expect(api.agent.run.mock.calls[0]).toEqual([
      {
        text: 'example.com',
        attachments: [
          { kind: 'image', name: 'shot.png', mediaType: 'image/png', data: 'iVBORw==' },
        ],
      },
    ])
    expect(api.stacks.openAddress).not.toHaveBeenCalled()
  })

  it('turns long pasted text into a chip and rejects unsupported files', async () => {
    const { box } = await openPrompt()
    const long = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n')
    fireEvent.paste(box, { clipboardData: { files: [], getData: () => long } })
    expect(screen.getByRole('button', { name: 'Preview Pasted text' }).textContent).toContain(
      '30 lines',
    )
    expect(box.value).toBe('')

    const video = new File(['x'], 'clip.mp4', { type: 'video/mp4' })
    fireEvent.paste(box, { clipboardData: { files: [video], getData: () => '' } })
    expect((await screen.findByRole('alert')).textContent).toContain('only images')
  })

  it('Escape stops a running assistant', async () => {
    const { api, emit, box } = await openPrompt()
    act(() => emit.state({ ...idleState, status: 'running' }))
    expect(screen.getByRole('status').textContent).toContain('Assistant is thinking')
    press(box, 'Escape')
    expect(api.agent.stop).toHaveBeenCalled()
    expect(screen.getByRole('textbox', { name: 'Prompt' })).toBeTruthy()
  })

  it('sends queries without any key; the CLI signs in on its own', async () => {
    const { api, box } = await openPrompt()
    type(box, 'hello there')
    press(box, 'Enter')
    await waitFor(() =>
      expect(api.agent.run).toHaveBeenCalledWith({ text: 'hello there', attachments: [] }),
    )
  })

  it('offers exactly the three Claude models, nested under Claude, and names the one in use', async () => {
    const { api, box } = await openPrompt({ settings: { model: 'claude-opus-5-5' } })
    const button = screen.getByRole('button', { name: 'Model: Claude Opus 5.5' })
    fireEvent.click(button)
    const menu = within(screen.getByRole('menu', { name: 'Model' }))
    const models = menu.getAllByRole('menuitemradio')
    expect(models.map((model) => model.textContent)).toEqual([
      expect.stringMatching(/^Haiku 4\.5/),
      expect.stringMatching(/^Sonnet 5\.5/),
      expect.stringMatching(/^Opus 5\.5/),
    ])
    // The keyboard starts on the model in use and walks up to the others.
    expect(document.activeElement).toBe(models[2])
    fireEvent.keyDown(models[2]!, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(models[1])
    const claude = menu.getByRole('menuitem', { name: 'Claude' })
    fireEvent.click(claude)
    expect(menu.queryAllByRole('menuitemradio')).toHaveLength(0)
    fireEvent.click(claude)
    fireEvent.click(menu.getByRole('menuitemradio', { name: /Haiku/ }))
    expect(api.agent.updateSettings).toHaveBeenCalledWith({ model: 'claude-haiku-4-5' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(box)
  })

  it('/model picks a model by short name, label or id and suggests the short names', async () => {
    const { api, box } = await openPrompt()
    type(box, '/model o')
    const suggested = within(await screen.findByRole('listbox')).getAllByRole('option')
    expect(suggested.map((o) => o.textContent).join(' ')).toContain('opus')

    type(box, '/model opus')
    press(box, 'Enter')
    await waitFor(() =>
      expect(api.agent.updateSettings).toHaveBeenCalledWith({ model: 'claude-opus-5-5' }),
    )
    expect((await screen.findByRole('status')).textContent).toContain('Opus 5.5')
    type(box, '/model Haiku 4.5')
    press(box, 'Enter')
    await waitFor(() =>
      expect(api.agent.updateSettings).toHaveBeenCalledWith({ model: 'claude-haiku-4-5' }),
    )
    type(box, '/model ollama:qwen3:8b')
    press(box, 'Enter')
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Choose one of: haiku, sonnet, opus',
    )
    expect(api.agent.updateSettings).toHaveBeenCalledTimes(2)
  })

  it('/settings shows the current settings and suggests each setting, then its values', async () => {
    const { api, box } = await openPrompt({ settings: { model: 'claude-opus-5-5' } })
    type(box, '/settings')
    press(box, 'Enter')
    const status = (await screen.findByRole('status')).textContent!
    expect(status).toContain('Theme: system default')
    expect(status).toContain('Model: Opus 5.5')
    expect(status).toContain('Page access: off')
    expect(status).toContain('History access: on')
    expect(api.appearance.get).toHaveBeenCalled()

    type(box, '/settings ')
    const settings = within(await screen.findByRole('listbox')).getAllByRole('option')
    expect(settings.map((o) => o.textContent).join(' ')).toMatch(
      /Theme.*Model.*Page access.*History access/,
    )
    type(box, '/settings theme ')
    const needs = within(await screen.findByRole('listbox')).getAllByRole('option')
    expect(needs.map((o) => o.textContent).join(' ')).toContain('Light, for astigmatism')
    type(box, '/settings model ')
    const models = within(await screen.findByRole('listbox')).getAllByRole('option')
    expect(models.map((o) => o.textContent).join(' ')).toContain('Haiku 4.5')
  })

  it('/settings theme opens the theme picker for a need, a typed description or nothing; default resets', async () => {
    const { api, box } = await openPrompt()
    type(box, '/settings theme astigmatism')
    press(box, 'Enter')
    await waitFor(() =>
      expect(api.appearance.requestOpen).toHaveBeenCalledWith({
        description: 'a light theme suitable for astigmatism',
      }),
    )
    type(box, '/settings theme warm and calm for reading at night')
    press(box, 'Enter')
    await waitFor(() =>
      expect(api.appearance.requestOpen).toHaveBeenLastCalledWith({
        description: 'warm and calm for reading at night',
      }),
    )
    type(box, '/settings theme default')
    press(box, 'Enter')
    await waitFor(() => expect(api.appearance.set).toHaveBeenCalledWith(null))
    expect((await screen.findByRole('status')).textContent).toContain('system default')
  })

  it('/settings model and access settings work like their own commands', async () => {
    const { api, box } = await openPrompt()
    type(box, '/settings model haiku')
    press(box, 'Enter')
    await waitFor(() =>
      expect(api.agent.updateSettings).toHaveBeenCalledWith({ model: 'claude-haiku-4-5' }),
    )
    type(box, '/settings page-access on')
    press(box, 'Enter')
    await waitFor(() => expect(api.agent.updateSettings).toHaveBeenCalledWith({ pageAccess: true }))
    type(box, '/settings colour red')
    press(box, 'Enter')
    expect((await screen.findByRole('alert')).textContent).toContain('No setting colour')
  })

  it('/welcome opens the welcome page', async () => {
    const { api, box } = await openPrompt()
    type(box, '/welcome')
    press(box, 'Enter')
    await waitFor(() => expect(api.welcome.requestOpen).toHaveBeenCalled())
  })

  it('/debug toggles the debugger and /page-access switches page access', async () => {
    const { api, box } = await openPrompt()
    type(box, '/debug')
    press(box, 'Enter')
    await waitFor(() => expect(api.agent.toggleDebug).toHaveBeenCalled())
    type(box, '/page-access on')
    press(box, 'Enter')
    await waitFor(() => expect(api.agent.updateSettings).toHaveBeenCalledWith({ pageAccess: true }))
    expect((await screen.findByRole('status')).textContent).toContain('Page access on')
  })

  it('/history-access turns history search off and on', async () => {
    const { api, box } = await openPrompt()
    type(box, '/history-access off')
    press(box, 'Enter')
    await waitFor(() =>
      expect(api.agent.updateSettings).toHaveBeenCalledWith({ historyAccess: false }),
    )
    expect((await screen.findByRole('status')).textContent).toContain('History access off')
  })

  it('/home sets, shows, clears and resets the page new stacks open at', async () => {
    const { api, box } = await openPrompt()
    type(box, '/home example.com')
    press(box, 'Enter')
    await waitFor(() => expect(api.stacks.setHome).toHaveBeenCalledWith('https://example.com/'))
    type(box, '/home')
    press(box, 'Enter')
    await waitFor(async () =>
      expect((await screen.findByRole('status')).textContent).toContain(
        'New tabs open at https://example.com/. Use',
      ),
    )
    type(box, '/home clear')
    press(box, 'Enter')
    await waitFor(() => expect(api.stacks.setHome).toHaveBeenLastCalledWith(null))
    type(box, '/home reset')
    press(box, 'Enter')
    await waitFor(() =>
      expect(api.stacks.setHome).toHaveBeenLastCalledWith('https://www.bing.com/'),
    )
    type(box, '/home not a url')
    press(box, 'Enter')
    expect((await screen.findByRole('alert')).textContent).toContain('is not a web address')
  })

  it('suggests what was just submitted without reopening', async () => {
    const { api, box } = await openPrompt()
    api.prompt.history.mockResolvedValue([
      { kind: 'url', text: 'https://example.com/', at: 1 },
    ] as never)
    type(box, 'example.com')
    press(box, 'Enter')
    await waitFor(() => expect(api.prompt.record).toHaveBeenCalled())
    type(box, 'exa')
    expect((await screen.findByRole('listbox')).textContent).toContain('https://example.com/')
  })
})
