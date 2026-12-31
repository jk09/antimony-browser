import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
} from 'react'
import {
  claudeModels,
  DEFAULT_MODEL,
  isActing,
  limits,
  type AgentSettings,
  type AgentState,
  type Attachment,
} from '../../agent/ipc'
import { themeNeeds } from '../../appearance/ipc'
import type { VisitedSuggestion } from '../../history/ipc'
import type { MenuEntry } from '../../menu/ipc'
import type { NavigationState } from '../../navigation/ipc'
import type { Skill } from '../../skills/ipc'
import { argumentHint } from '../../../shared/macro-args'
import type { StackPages, StacksState } from '../../stacks/ipc'
import { droppedPage, holdsContext, type DraggedPage } from '../../../shared/page-drag'
import { promptCommands, type HistoryEntry } from '../ipc'
import { classify } from '../shared/classify'
import { historyText } from '../shared/history'
import {
  MENTION_LIMIT,
  mentionOnly,
  mentionTyped,
  commandMatches,
  resolveRefs,
  commandLimit,
  stackRefs,
  suggest,
  suggestMentions,
  withVisited,
  type OptionNode,
  type SuggestCommand,
  type Suggestion,
} from '../shared/suggest'
import { imageUrl, isLongPaste, pageName, readFiles, TOO_MANY } from './attachments'
import { runCommand, type CommandResult } from './commands'
import { ContextItems } from './ContextItems'
import { ContextMenu } from './ContextMenu'
import { chevronDown } from './icons'
import { modelName, ModelMenu } from './ModelMenu'
import { placePopup, PromptPopup } from './PromptPopup'
import { suggestionId, SuggestionList } from './SuggestionList'
import { useSubscription } from './useSubscription'

type Message = NonNullable<CommandResult['message']>

const MAX_INPUT_HEIGHT = 200

/** The application menu as `/menu`'s nested arguments; disabled items say so. */
const menuOptions = (entries: MenuEntry[]): OptionNode[] =>
  entries.map((entry) => ({
    name: entry.name,
    label: entry.label,
    ...((entry.accelerator || !entry.enabled) && {
      detail: entry.enabled ? entry.accelerator : 'Disabled',
    }),
    ...(entry.children && { children: menuOptions(entry.children) }),
  }))

const onOff: OptionNode[] = [
  { name: 'on', label: 'On' },
  { name: 'off', label: 'Off' },
]

/** /settings: each setting, then its values (theme: usability needs, or any typed text). */
const settingsOptions: OptionNode[] = [
  {
    name: 'theme',
    label: 'Theme',
    ai: true,
    children: [
      ...themeNeeds.map((need) => ({ name: need.name, label: need.label, detail: 'Show themes' })),
      {
        name: 'default',
        label: 'System default',
        detail: 'Follow the system light or dark look',
        ai: false,
      },
    ],
  },
  {
    name: 'model',
    label: 'Model',
    children: claudeModels.map((model) => ({
      name: model.short,
      label: model.label,
      detail: model.description,
    })),
  },
  { name: 'page-access', label: 'Page access', children: onOff },
  { name: 'history-access', label: 'History access', children: onOff },
]

/** What people need most, listed after their own macros and before the other commands. */
const common = [
  'bookmark',
  'history',
  'recall',
  'link-summaries',
  'translate',
  'note',
  'settings',
  'help',
]
const place = (command: SuggestCommand) =>
  command.macro ? -1 : common.includes(command.name) ? common.indexOf(command.name) : common.length

/** Shown while the prompt is empty: one example of each thing that can be typed. */
export const PLACEHOLDER = `Type an address, a question or a /command
wikipedia.org – opens the page
find the bread recipe I read last week – asks the AI
/history bread – runs a command`

/** How long a handed-over entry stays visible in the prompt before it runs: just long enough to see. */
export const HANDOFF_MS = 140

/** What the field of view, or a command the assistant suggested, puts in the sidebar prompt. */
export interface Handoff {
  /** Distinguishes one handoff from the next, so the same text can be sent twice. */
  id: number
  text: string
  attachments: Attachment[]
  /** False leaves the text in the prompt for the user to run. */
  run: boolean
}

/** Makes a prompt a composer: Enter sends the entry on instead of running it. */
export interface Compose {
  onSend: (entry: { text: string; attachments: Attachment[] }) => void
  /** Escape with no suggestions open. */
  onEscape: () => void
}

/**
 * The prompt: a Claude-style card at the bottom of the assistant panel. URLs and /commands are
 * handled without the model; everything else goes to the assistant. `focusRequest` changes on
 * every Ctrl/Cmd+Alt+I, which focuses the input and selects its text. As a composer (the field of
 * view) it only collects the entry; a new `handoff` makes it run an entry composed elsewhere.
 */
export function Prompt({
  focusRequest = 0,
  compose,
  handoff,
}: {
  focusRequest?: number
  compose?: Compose
  handoff?: Handoff | null
}) {
  const api = window.antimony
  const [text, setText] = useState('')
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [preview, setPreview] = useState<number | null>(null)
  const [message, setMessage] = useState<Message | null>(null)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [selected, setSelected] = useState(-1)
  const [listHidden, setListHidden] = useState(false)
  const [recall, setRecall] = useState(-1)
  const [visited, setVisited] = useState<{ text: string; pages: VisitedSuggestion[] }>({
    text: '',
    pages: [],
  })
  /** The open popup of the row under the input. */
  const [popup, setPopup] = useState<{ name: 'context' | 'model'; place: CSSProperties } | null>(
    null,
  )
  const [dropping, setDropping] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const files = useRef<HTMLInputElement>(null)

  const agent = useSubscription<AgentState>(api.agent.state, api.agent.onStateChanged)
  const settings = useSubscription<AgentSettings>(api.agent.settings, api.agent.onSettingsChanged)
  const navigation = useSubscription<NavigationState>(
    api.navigation.state,
    api.navigation.onStateChanged,
  )
  const url = navigation?.url ?? ''
  const title = navigation?.title ?? ''
  const currentPage = useMemo<DraggedPage | null>(() => (url ? { url, title } : null), [url, title])
  const pageAccess = settings?.pageAccess ?? false
  const skillList = useSubscription<Skill[]>(api.skills.list, api.skills.onListChanged)
  const skills = useMemo(() => skillList ?? [], [skillList])
  const stackState = useSubscription<StacksState>(api.stacks.state, api.stacks.onChanged)
  const stacks = useMemo(() => stackState?.stacks ?? [], [stackState])
  // Every stack's pages for `@` and the + menu, fetched while either is open, until stacks change.
  const [pageCache, setPageCache] = useState<{ for: StacksState | null; pages: StackPages[] }>({
    for: null,
    pages: [],
  })
  const stackPages = useMemo<StackPages[] | null>(
    () => (pageCache.for !== null && pageCache.for === stackState ? pageCache.pages : null),
    [pageCache, stackState],
  )
  const [menu, setMenu] = useState<MenuEntry[]>([])
  const [toolNames, setToolNames] = useState<string[]>([])
  const running = agent !== null && agent.status !== 'idle'

  // Load history and the menu, and focus, at start and on every request.
  useEffect(() => {
    api.prompt
      .history()
      .then(setHistory)
      .catch((reason: unknown) => console.error(reason))
    api.menu
      .items()
      .then(setMenu)
      .catch((reason: unknown) => console.error(reason))
    input.current?.focus()
    input.current?.select()
  }, [api, focusRequest])

  // The tools `/help` can explain; they don't change while the browser runs.
  useEffect(() => {
    api.agent
      .toolNames()
      .then(setToolNames)
      .catch((reason: unknown) => console.error(reason))
  }, [api])

  // Grow the text area with its content, the examples included, up to a limit; again when another
  // width wraps the lines differently.
  useEffect(() => {
    const area = input.current
    if (!area) return
    const fit = () => {
      // A scroll bar only past the limit: its width would wrap the lines earlier.
      area.style.overflowY = 'hidden'
      area.style.height = 'auto'
      const { scrollHeight } = area
      area.style.height = `${Math.min(scrollHeight, MAX_INPUT_HEIGHT)}px`
      if (scrollHeight > MAX_INPUT_HEIGHT) area.style.overflowY = 'auto'
    }
    fit()
    let { offsetWidth } = area
    const observer = new ResizeObserver(() => {
      if (area.offsetWidth === offsetWidth) return
      offsetWidth = area.offsetWidth
      fit()
    })
    observer.observe(area)
    return () => observer.disconnect()
  }, [text])

  const commands = useMemo<SuggestCommand[]>(() => {
    const saved = skills.filter((skill) => !skill.builtin).map((skill) => skill.name)
    // A name can be a tool's and a skill's: suggested once, and /help shows both.
    const helpNames = [
      ...new Set([
        ...toolNames,
        ...promptCommands.map((command) => command.name),
        ...skills.map((skill) => skill.name),
      ]),
    ]
    const all: SuggestCommand[] = [
      ...promptCommands.map((command) =>
        command.name === 'forget'
          ? { ...command, options: saved }
          : command.name === 'menu'
            ? { ...command, tree: menuOptions(menu) }
            : command.name === 'settings'
              ? { ...command, tree: settingsOptions }
              : command.name === 'help'
                ? { ...command, options: helpNames }
                : command,
      ),
      ...skills.map((skill) => ({
        name: skill.name,
        usage: skill.params.map((param) => `<${param.name}>`).join(' '),
        description: skill.description || (skill.builtin ? 'Built-in skill' : 'Macro'),
        macro: !skill.builtin,
        ...(skill.ai && { ai: true }),
      })),
    ]
    return all.sort((a, b) => place(a) - place(b) || a.name.localeCompare(b.name))
  }, [skills, menu, toolNames])

  // Pages from browsing history whose address starts with what's typed.
  useEffect(() => {
    const typed = text.trim()
    if (!typed || typed.startsWith('/') || typed.startsWith('?') || /\s/.test(typed)) return
    let stale = false
    api.history
      .suggest(typed)
      .then((pages) => {
        if (!stale) setVisited({ text, pages })
      })
      .catch((reason: unknown) => console.error(reason))
    return () => {
      stale = true
    }
  }, [api, text])

  // Macros with parameters take `@` references as arguments.
  const macroNames = useMemo(
    () =>
      new Set(
        skills.filter((skill) => !skill.builtin && skill.params.length > 0).map((s) => s.name),
      ),
    [skills],
  )
  const inMacro = useCallback((name: string) => macroNames.has(name), [macroNames])
  const listsPages = mentionTyped(text, inMacro) !== null || popup?.name === 'context'
  useEffect(() => {
    if (!listsPages || stackPages !== null || stackState === null) return
    let stale = false
    api.stacks
      .pages()
      .then((pages) => {
        if (!stale) setPageCache({ for: stackState, pages })
      })
      .catch((reason: unknown) => console.error(reason))
    return () => {
      stale = true
    }
  }, [api, listsPages, stackPages, stackState])

  // Until the pages arrive, `@` lists the stacks alone.
  const mentionTargets = useMemo<StackPages[]>(
    () =>
      stackPages ??
      stacks.map((stack) => ({
        id: stack.id,
        name: stack.name,
        rootTitle: stack.rootTitle,
        rows: [],
        activeId: null,
      })),
    [stackPages, stacks],
  )

  const { suggestions, more } = useMemo(() => {
    if (listHidden || recall !== -1) return { suggestions: [], more: 0 }
    const mentions = suggestMentions(text, mentionTargets, MENTION_LIMIT, inMacro)
    if (mentions.items.length > 0) return { suggestions: mentions.items, more: mentions.more }
    return {
      suggestions: withVisited(
        suggest(text, history, commands),
        visited.text === text ? visited.pages : [],
        text,
      ),
      more: Math.max(0, (commandMatches(text, commands)?.length ?? 0) - commandLimit(text)),
    }
  }, [text, history, commands, listHidden, recall, visited, mentionTargets, inMacro])

  // While a macro is typed, its parameters still to type, shown faintly after the text.
  const hint = useMemo(() => {
    const typed = /^\/([a-z][a-z0-9-]*)([^\n]*)$/.exec(text)
    const macro = typed && skills.find((skill) => skill.name === typed[1] && !skill.builtin)
    return macro ? argumentHint(macro.params, typed[2]!) : ''
  }, [text, skills])

  const edit = (value: string) => {
    setText(value)
    setMessage(null)
    setSelected(-1)
    setListHidden(false)
    setRecall(-1)
  }

  /** Clears what's left of the last input once it has been handled. */
  const reset = () => {
    setMessage(null)
    setPreview(null)
    setSelected(-1)
    setRecall(-1)
  }

  // The panel stays open, so suggestions pick up each new entry right away.
  const record = (kind: HistoryEntry['kind'], value: string) => {
    api.prompt
      .record({ kind, text: value })
      .then(() => api.prompt.history())
      .then(setHistory)
      .catch((reason: unknown) => console.error(reason))
  }

  const addAttachments = (added: Attachment[], error: string | null) => {
    setAttachments((current) => [...current, ...added])
    if (error) setMessage({ kind: 'error', text: error })
  }

  const addFiles = (chosen: File[]) =>
    void readFiles(chosen, attachments.length).then(({ attachments: added, error }) =>
      addAttachments(added, error),
    )

  /** The page on screen is in the context while the assistant may read it. */
  const setPageAccess = (on: boolean) => {
    void api.agent.updateSettings({ pageAccess: on })
    // Back to the input, so ↑ and Enter ask again.
    input.current?.focus()
  }

  const addPage = (page: DraggedPage) => {
    input.current?.focus()
    if (page.url === url) {
      setPageAccess(true)
      return
    }
    if (attachments.some((item) => item.kind === 'page' && item.url === page.url)) return
    if (attachments.length >= limits.attachments) {
      setMessage({ kind: 'error', text: TOO_MANY })
      return
    }
    addAttachments([{ kind: 'page', name: pageName(page), url: page.url }], null)
  }

  /** Opens a popup of the row, or closes it when it is open. */
  const toggle = (name: 'context' | 'model', button: HTMLElement) =>
    setPopup(
      popup?.name === name
        ? null
        : {
            name,
            place:
              name === 'context'
                ? placePopup(button, 420, 'left')
                : placePopup(button, 320, 'right'),
          },
    )
  const closePopup = (back: boolean) => {
    setPopup(null)
    if (back) input.current?.focus()
  }

  /** Text attachments with the outline of each stack the text names with `@name`. */
  const stackAttachments = async (value: string): Promise<Attachment[]> => {
    const names = stackRefs(
      value,
      stacks.map((stack) => stack.name),
    )
    const outlines = await Promise.all(names.map((name) => api.stacks.outline(name)))
    return names.flatMap((name, index) => {
      const outline = outlines[index]
      return outline ? [{ kind: 'text' as const, name: `@${name}`, text: outline }] : []
    })
  }

  /** Switches to a stack, or opens one of its pages, without the model. */
  const goTo = async (target: NonNullable<Suggestion['target']>) => {
    if (running) {
      setMessage({ kind: 'error', text: 'Stop the current run first (Esc).' })
      return
    }
    record('command', target.reference)
    setText('')
    reset()
    try {
      if (target.nodeId === undefined) await api.stacks.switch(target.stackId)
      else await api.stacks.openPage(target.stackId, target.nodeId)
    } catch (reason) {
      setMessage({
        kind: 'error',
        text: reason instanceof Error ? reason.message : String(reason),
      })
    }
  }

  /** The stack or page an `@name` or `@name/ref` names, or null. */
  const resolveMention = async (
    value: string,
  ): Promise<NonNullable<Suggestion['target']> | null> => {
    const alone = /^@([a-z0-9-]+)(?:\/([a-z0-9-]+))?$/.exec(value.trim())
    if (!alone) return null
    const [reference, name, ref] = alone
    if (ref === undefined) {
      const stack = stacks.find((candidate) => candidate.name === name)
      return stack ? { stackId: stack.id, reference } : null
    }
    // A handed-over entry can arrive before this prompt has the pages.
    const pages = stackPages ?? (await api.stacks.pages())
    const stack = pages.find((candidate) => candidate.name === name)
    const row = stack?.rows.find((candidate) => candidate.ref === ref)
    return stack && row ? { stackId: stack.id, nodeId: row.id, reference } : null
  }

  const submit = async (value = text, entered = attachments) => {
    if (compose) {
      if (value.trim() === '' && entered.length === 0) return
      compose.onSend({ text: value, attachments: entered })
      return
    }
    // `@name` or `@name/ref` alone goes there, without the model.
    const mentioned = await resolveMention(value)
    if (mentioned) {
      await goTo(mentioned)
      return
    }
    const parsed = classify(value, {
      hasAttachments: entered.length > 0,
      toUrl: api.navigation.toUrl,
    })
    try {
      switch (parsed.kind) {
        case 'empty':
          return
        case 'special':
          setText('')
          reset()
          setMessage({ kind: 'info', text: parsed.hint })
          return
        case 'url':
          record('url', parsed.url)
          setText('')
          reset()
          await api.stacks.openAddress(parsed.url)
          return
        case 'query': {
          if (running) {
            setMessage({ kind: 'error', text: 'Stop the current run first (Esc).' })
            return
          }
          const referenced = await stackAttachments(parsed.text)
          if (entered.length + referenced.length > limits.attachments) {
            setMessage({ kind: 'error', text: TOO_MANY })
            return
          }
          if (parsed.text) record('query', parsed.text)
          await api.agent.run({ text: parsed.text, attachments: [...entered, ...referenced] })
          setText('')
          setAttachments([])
          setPreview(null)
          return
        }
        case 'command': {
          record('command', historyText(value))
          setText('')
          const result = await runCommand(parsed.name, parsed.args, {
            skills,
            settings,
            // `@stack` and `@stack/ref` arguments become the page's URL.
            resolveArgs: async (args) => {
              const names = stackRefs(
                args,
                stacks.map((stack) => stack.name),
              )
              if (names.length === 0) return args
              return resolveRefs(args, stackPages ?? (await api.stacks.pages()))
            },
          })
          setMessage(result.message ?? null)
          // A command that didn't run keeps its text, so the user completes it instead of retyping.
          if (result.message?.kind === 'error') setText(value)
          if (result.close) reset()
          return
        }
      }
    } catch (reason) {
      setMessage({ kind: 'error', text: reason instanceof Error ? reason.message : String(reason) })
    }
  }

  // An entry composed in the field of view runs here, as if typed.
  const handled = useRef<number | null>(null)
  const latestSubmit = useRef(submit)
  useLayoutEffect(() => {
    latestSubmit.current = submit
  })
  useEffect(() => {
    if (!handoff || handled.current === handoff.id) return
    handled.current = handoff.id
    // The entry lands in the input first, then runs; a refused run leaves it there to edit.
    setText(handoff.text)
    setAttachments((current) => (handoff.run ? handoff.attachments : current))
    if (handoff.run) {
      setTimeout(() => void latestSubmit.current(handoff.text, handoff.attachments), HANDOFF_MS)
    } else input.current?.focus()
  }, [handoff])

  const accept = (suggestion: Suggestion, andSubmit: boolean) => {
    // A stack or page picked with nothing else typed goes there at once; else it's inserted.
    if (andSubmit && suggestion.target && mentionOnly(text)) {
      // The field of view hands the reference over; the sidebar prompt goes there.
      if (compose) compose.onSend({ text: suggestion.target.reference, attachments })
      else void goTo(suggestion.target)
      return
    }
    setText(suggestion.text)
    setSelected(-1)
    setListHidden(true)
    input.current?.focus()
    // A command that still needs arguments ends with a space: fill it in, don't run it yet.
    if (andSubmit && !suggestion.text.endsWith(' ')) void submit(suggestion.text)
    else setListHidden(false)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return
    const listed = suggestions.length > 0
    switch (event.key) {
      case 'Enter':
        if (event.shiftKey) return
        event.preventDefault()
        if (listed && selected >= 0) accept(suggestions[selected]!, true)
        else void submit()
        return
      case 'Tab':
        // Ctrl+Tab opens the overview of all stacks.
        if (!listed || event.ctrlKey) return
        event.preventDefault()
        accept(suggestions[Math.max(selected, 0)]!, false)
        return
      case 'ArrowRight':
        if (listed && selected >= 0 && input.current?.selectionStart === text.length) {
          event.preventDefault()
          accept(suggestions[selected]!, false)
        }
        return
      case 'ArrowDown':
        if (listed) {
          event.preventDefault()
          setSelected((index) => (index + 1) % suggestions.length)
        } else if (recall !== -1) {
          event.preventDefault()
          const next = recall - 1
          setRecall(next)
          setText(next === -1 ? '' : history[next]!.text)
        }
        return
      case 'ArrowUp':
        if (listed) {
          event.preventDefault()
          setSelected((index) => (index <= 0 ? suggestions.length - 1 : index - 1))
        } else if ((text === '' || recall !== -1) && recall < history.length - 1) {
          // Like a shell: step back through what was submitted before.
          event.preventDefault()
          const next = recall + 1
          setRecall(next)
          setText(history[next]!.text)
        }
        return
      case 'Escape':
        event.preventDefault()
        if (listed) setListHidden(true)
        else if (compose) compose.onEscape()
        else if (running) void api.agent.stop()
        return
    }
  }

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedFiles = Array.from(event.clipboardData.files)
    if (pastedFiles.length > 0) {
      event.preventDefault()
      addFiles(pastedFiles)
      return
    }
    const pasted = event.clipboardData.getData('text/plain')
    if (isLongPaste(pasted)) {
      event.preventDefault()
      addAttachments([{ kind: 'text', name: 'Pasted text', text: pasted }], null)
    }
  }

  const onDrop = (event: DragEvent) => {
    setDropping(false)
    const dropped = Array.from(event.dataTransfer.files)
    const page = droppedPage(event.dataTransfer)
    // Text goes into the input, as anywhere.
    if (dropped.length === 0 && !page) return
    event.preventDefault()
    // A picture dragged out of a page comes with its address; the picture is what was meant.
    if (dropped.length > 0) addFiles(dropped)
    else if (page) addPage(page)
    input.current?.focus()
  }

  const status = running ? (
    <span className="prompt-status" role="status">
      <span className="prompt-status-dot" aria-hidden="true" />
      {agent?.status === 'awaiting-approval'
        ? 'Waiting for your approval…'
        : agent && isActing(agent)
          ? 'Assistant is acting…'
          : 'Assistant is thinking…'}
    </span>
  ) : null

  const model = settings?.model ?? DEFAULT_MODEL
  const hasInput = text.trim() !== '' || attachments.length > 0
  return (
    <div
      className={`prompt-card${dropping ? ' dropping' : ''}`}
      role="group"
      aria-label="Prompt"
      onDragOver={(event) => {
        if (!holdsContext(event.dataTransfer)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        setDropping(true)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false)
      }}
      onDrop={onDrop}
    >
      <ContextItems
        current={pageAccess ? (currentPage ? pageName(currentPage) : 'none open yet') : null}
        attachments={attachments}
        onRemoveCurrent={() => setPageAccess(false)}
        onRemove={(index) => {
          setAttachments((current) => current.filter((_, i) => i !== index))
          setPreview(null)
          input.current?.focus()
        }}
        onPreview={(index) => setPreview(preview === index ? null : index)}
      />
      {status}
      {message && (
        <p
          className={`prompt-message ${message.kind}`}
          role={message.kind === 'error' ? 'alert' : 'status'}
        >
          {message.text}
          {message.fixes?.map((fix, index) => (
            <span key={fix}>
              {index > 0 ? ', ' : ' '}
              <button
                type="button"
                className="prompt-fix"
                title="Run this instead"
                onClick={() => {
                  input.current?.focus()
                  void submit(fix)
                }}
              >
                {fix}
              </button>
            </span>
          ))}
          {message.fixes && '?'}
        </p>
      )}
      {preview !== null && attachments[preview] && (
        <div className="prompt-preview">
          <Preview attachment={attachments[preview]} />
        </div>
      )}
      {suggestions.length > 0 && (
        <SuggestionList
          suggestions={suggestions}
          more={more}
          selected={selected}
          onPick={(suggestion) => accept(suggestion, true)}
        />
      )}
      <div className="prompt-input-wrap">
        {hint && (
          <div className="prompt-ghost" aria-hidden="true" data-testid="prompt-hint">
            <span className="prompt-ghost-typed">{text}</span>
            <span className="prompt-ghost-hint">{hint}</span>
          </div>
        )}
        <textarea
          ref={input}
          className="prompt-input"
          aria-label="Prompt"
          aria-description={hint ? `Arguments: ${hint.trim()}` : undefined}
          aria-autocomplete="list"
          aria-controls={suggestions.length > 0 ? 'prompt-suggestions' : undefined}
          aria-activedescendant={selected >= 0 ? suggestionId(selected) : undefined}
          placeholder={PLACEHOLDER}
          rows={1}
          spellCheck={false}
          value={text}
          onChange={(event) => edit(event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
        />
      </div>
      <div className="prompt-row">
        <button
          type="button"
          className="prompt-icon"
          title="Add context: this page, files, other pages"
          aria-label="Add context"
          aria-haspopup="dialog"
          aria-expanded={popup?.name === 'context'}
          onClick={(event) => toggle('context', event.currentTarget)}
        >
          +
        </button>
        <input
          ref={files}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            const chosen = Array.from(event.target.files ?? [])
            event.target.value = ''
            addFiles(chosen)
            input.current?.focus()
          }}
        />
        <button
          type="button"
          className="prompt-icon"
          title="Skills and commands"
          aria-label="Skills and commands"
          onClick={() => {
            edit('/')
            input.current?.focus()
          }}
        >
          /
        </button>
        <span className="prompt-run">
          <button
            type="button"
            className="prompt-model"
            title="Choose the model"
            aria-label={`Model: ${modelName(model)}`}
            aria-haspopup="menu"
            aria-expanded={popup?.name === 'model'}
            onClick={(event) => toggle('model', event.currentTarget)}
          >
            <span className="prompt-model-name">{modelName(model)}</span>
            {chevronDown}
          </button>
          {running ? (
            <button
              type="button"
              className="prompt-send stop"
              aria-label="Stop"
              title="Stop (Esc)"
              onClick={() => void api.agent.stop()}
            >
              ■
            </button>
          ) : (
            <button
              type="button"
              className="prompt-send"
              aria-label="Send"
              title="Send (Enter)"
              disabled={!hasInput}
              onClick={() => void submit()}
            >
              ↑
            </button>
          )}
        </span>
      </div>
      {popup?.name === 'context' && (
        <PromptPopup
          key="context"
          label="Add context"
          role="dialog"
          place={popup.place}
          onClose={closePopup}
        >
          <ContextMenu
            current={currentPage}
            currentAdded={pageAccess}
            pages={stackPages}
            added={attachments.flatMap((item) => (item.kind === 'page' ? [item.url] : []))}
            onCurrent={() => {
              closePopup(true)
              setPageAccess(!pageAccess)
            }}
            onFiles={() => {
              closePopup(true)
              files.current?.click()
            }}
            onPage={(page) => {
              closePopup(true)
              addPage(page)
            }}
          />
        </PromptPopup>
      )}
      {popup?.name === 'model' && (
        <PromptPopup key="model" label="Model" role="menu" place={popup.place} onClose={closePopup}>
          <ModelMenu
            value={model}
            onPick={(picked) => {
              closePopup(true)
              void api.agent.updateSettings({ model: picked })
            }}
          />
        </PromptPopup>
      )}
    </div>
  )
}

/** What a click on an item of the context shows of it. */
function Preview({ attachment }: { attachment: Attachment }) {
  switch (attachment.kind) {
    case 'image':
      return <img src={imageUrl(attachment)} alt={attachment.name} />
    case 'text':
      return <pre>{attachment.text}</pre>
    case 'pdf':
      return <p>{attachment.name}: the assistant gets the whole PDF.</p>
    case 'page':
      return (
        <p>
          {attachment.url}
          <br />
          The assistant gets this page’s text as it was at your last visit.
        </p>
      )
  }
}
