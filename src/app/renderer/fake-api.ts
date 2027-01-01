// Test helper: a fake window.antimony whose events tests can fire.
import { vi } from 'vitest'
import type { ImportResult } from '../../features/import/ipc'
import type { AgentSettings, AgentState, CliCheck, DebugEvent } from '../../features/agent/ipc'
import type {
  CheckedTheme,
  OpenRequest as AppearanceOpen,
  Theme,
} from '../../features/appearance/ipc'
import { sampleTheme } from '../../features/appearance/shared/sample-theme'
import type {
  HistorySettings,
  OpenRequest,
  MapRequest,
  MapResult,
  RecallRequest,
  RecallResult,
  RecallShown,
} from '../../features/history/ipc'
import type { SendResult } from '../../features/feedback/ipc'
import type { UpdateState } from '../../features/update/ipc'
import { defaultSettings as viewerDefaults, type ViewerState } from '../../features/viewer/ipc'
import type { FindResult, FindStep } from '../../features/find/ipc'
import type { MenuEntry, RunResult } from '../../features/menu/ipc'
import type { NavigationState } from '../../features/navigation/ipc'
import type {
  Login,
  LoginInput,
  OpenRequest as PasswordsOpen,
  PasswordsStatus,
  OfferAnswer,
  SaveOffer,
  Result,
  Secret,
} from '../../features/passwords/ipc'
import { toUrl } from '../../features/navigation/shared/to-url'
import type { ScriptState } from '../../features/scripts/ipc'
import type { Skill } from '../../features/skills/ipc'
import type {
  RecordedPage,
  RecordedStack,
  StackCover,
  StackCommand,
  StackPages,
  IndexedStack,
  PageSound,
  StacksState,
  SystemPageId,
  SystemState,
} from '../../features/stacks/ipc'
import type { AntimonyApi } from '../../shared/api'

type Listener<T> = (value: T) => void

function channel<T>() {
  const listeners = new Set<Listener<T>>()
  return {
    subscribe: (listener: Listener<T>) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    emit: (value: T) => listeners.forEach((listener) => listener(value)),
  }
}

export const idleState: AgentState = { status: 'idle', items: [], approval: null }
export const defaultSettings: AgentSettings = {
  model: 'claude-sonnet-5-5',
  pageAccess: false,
  historyAccess: true,
}
export const builtins: Skill[] = ['reload', 'stop'].map((name) => ({
  name,
  description: `Built-in ${name}`,
  params: [],
  steps: [{ tool: name, input: {} }],
  builtin: true,
}))

export { sampleTheme } from '../../features/appearance/shared/sample-theme'

export const workingCli: CliCheck = {
  found: { ok: true },
  loggedIn: { ok: true },
  answered: { ok: true, model: 'claude-sonnet-5-5', ms: 1234 },
}

// jsdom has none; the prompt and the conversation use it to follow their size.
globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

export function fakeApi(
  options: {
    settings?: Partial<AgentSettings>
    skills?: Skill[]
    cliCheck?: CliCheck
    theme?: Theme | null
    candidates?: CheckedTheme[]
    /** The welcome page was finished before (default true, so it doesn't open in other tests). */
    welcomeDone?: boolean
    menu?: MenuEntry[]
    stacks?: StacksState
    stackPages?: StackPages[]
    stackIndex?: IndexedStack[]
    logins?: Login[]
    passwordsStatus?: PasswordsStatus
  } = {},
) {
  const open = channel<void>()
  const toggle = channel<void>()
  const fieldOfView = channel<void>()
  const state = channel<AgentState>()
  const settings = channel<AgentSettings>()
  const skills = channel<Skill[]>()
  const openSkills = channel<void>()
  const debugEvent = channel<{ event: DebugEvent; label: string }>()
  const debugToggled = channel<void>()
  const navigation = channel<NavigationState>()
  const findOpen = channel<void>()
  const findClosed = channel<void>()
  const findResult = channel<FindResult>()
  const update = channel<UpdateState>()
  const viewer = channel<ViewerState>()
  const script = channel<ScriptState | null>()
  const historyOpen = channel<OpenRequest>()
  const historyChanged = channel<void>()
  const historySettings = channel<HistorySettings>()
  const recallOpen = channel<string>()
  const recallShown = channel<RecallShown>()
  const mapOpen = channel<void>()
  const stacks = channel<StacksState>()
  const stackHistory = channel<string>()
  const sound = channel<PageSound[]>()
  const systemChanged = channel<SystemState>()
  /** The System stack as main keeps it; `emit.leaveSystem` is a click on another stack. */
  let system: SystemState = { open: [], shown: null, asked: 0 }
  const setSystem = (next: SystemState) => {
    system = next
    systemChanged.emit(next)
  }
  const stackCommand = channel<StackCommand>()
  const welcomeOpen = channel<void>()
  const passwordsOpen = channel<PasswordsOpen>()
  const passwordsOffer = channel<SaveOffer | null>()
  const passwordsChanged = channel<void>()
  const themeChanged = channel<Theme | null>()
  const appearanceOpen = channel<AppearanceOpen>()
  let theme: Theme | null = options.theme ?? null
  let home: string | null = null
  const currentSettings = { ...defaultSettings, ...options.settings }

  const api = {
    versions: { chrome: '140.0.0.0', electron: '44.0.0' },
    agent: {
      run: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
      approve: vi.fn(async () => {}),
      newConversation: vi.fn(async () => {}),
      state: vi.fn(async () => idleState),
      onStateChanged: state.subscribe,
      settings: vi.fn(async () => currentSettings),
      updateSettings: vi.fn(async (update) => ({ ...currentSettings, ...update })),
      onSettingsChanged: settings.subscribe,
      help: vi.fn(async (_name: string) => {}),
      toolNames: vi.fn(async () => ['navigate', 'reload', 'search_history']),
      checkCli: vi.fn(async () => options.cliCheck ?? workingCli),
      debugLog: vi.fn(async () => []),
      onDebugEvent: (listener: (event: DebugEvent, label: string) => void) =>
        debugEvent.subscribe(({ event, label }) => listener(event, label)),
      toggleDebug: vi.fn(async () => debugToggled.emit()),
      onDebugToggled: debugToggled.subscribe,
    },
    find: {
      search: vi.fn(async (_text: string) => {}),
      step: vi.fn(async (_direction: FindStep) => {}),
      close: vi.fn(async () => {}),
      onOpen: findOpen.subscribe,
      onClosed: findClosed.subscribe,
      onResultChanged: findResult.subscribe,
    },
    update: {
      state: vi.fn(async (): Promise<UpdateState> => ({ kind: 'none' })),
      run: vi.fn(async () => {}),
      onStateChanged: update.subscribe,
    },
    viewer: {
      state: vi.fn(async (): Promise<ViewerState> => ({ mode: 'off', settings: viewerDefaults })),
      toggle: vi.fn(async () => {}),
      update: vi.fn(async () => {}),
      onStateChanged: viewer.subscribe,
    },
    history: {
      suggest: vi.fn(async (_text: string) => []),
      search: vi.fn(async (_request) => ({ pages: [] })),
      screenshot: vi.fn(async (_id: number) => null),
      current: vi.fn(async () => null),
      setNote: vi.fn(async (_id: number, _note: string | null) => {}),
      delete: vi.fn(async (_id: number) => {}),
      clear: vi.fn(async (_all: boolean) => {}),
      settings: vi.fn(async () => ({ summaries: false, topics: true })),
      updateSettings: vi.fn(async (update) => ({ summaries: false, topics: true, ...update })),
      requestOpen: vi.fn(async (request: OpenRequest) => historyOpen.emit(request)),
      onOpen: historyOpen.subscribe,
      recall: vi.fn(async (_request: RecallRequest): Promise<RecallResult> => ({
        view: 'words',
        pages: [],
        keywords: [],
      })),
      cancelRecall: vi.fn(async () => {}),
      requestRecall: vi.fn(async (query: string) => recallOpen.emit(query)),
      onOpenRecall: recallOpen.subscribe,
      map: vi.fn(async (_request: MapRequest): Promise<MapResult> => ({
        nodes: [],
        edges: [],
        groups: [],
        total: 0,
      })),
      requestMap: vi.fn(async () => mapOpen.emit()),
      onOpenMap: mapOpen.subscribe,
      onRecallShown: recallShown.subscribe,
      onChanged: historyChanged.subscribe,
      onSettingsChanged: historySettings.subscribe,
    },
    menu: {
      items: vi.fn(async () => options.menu ?? []),
      run: vi.fn(async (_path: string[]): Promise<RunResult> => ({ ok: true })),
      barOpening: vi.fn(async () => {}),
      barPlace: vi.fn(async () => {}),
      barPick: vi.fn(async (_path: string[]): Promise<RunResult> => ({ ok: true })),
      barLeave: vi.fn(async () => {}),
    },
    navigation: {
      go: vi.fn(async () => {}),
      back: vi.fn(async () => {}),
      forward: vi.fn(async () => {}),
      reload: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
      zoom: vi.fn(async () => {}),
      retry: vi.fn(async () => {}),
      wait: vi.fn(async () => {}),
      state: vi.fn(async (): Promise<NavigationState> => ({
        url: '',
        title: '',
        loading: false,
        canGoBack: false,
        canGoForward: false,
        zoom: 1,
        covered: false,
      })),
      setInsets: vi.fn(async () => {}),
      onStateChanged: navigation.subscribe,
      toUrl,
    },
    passwords: {
      status: vi.fn(
        async (): Promise<PasswordsStatus> =>
          options.passwordsStatus ?? { available: true, reason: '' },
      ),
      list: vi.fn(async () => options.logins ?? []),
      save: vi.fn(async (_login: LoginInput): Promise<Result> => ({ ok: true })),
      delete: vi.fn(async (_id: string): Promise<Result> => ({ ok: true })),
      reveal: vi.fn(async (_id: string): Promise<Secret> => ({ ok: true, password: 'hunter2' })),
      copy: vi.fn(async (_id: string): Promise<Result> => ({ ok: true })),
      generate: vi.fn(async () => 'Generated-1'),
      requestOpen: vi.fn(async () => passwordsOpen.emit({})),
      onOpen: passwordsOpen.subscribe,
      onListChanged: passwordsChanged.subscribe,
      answerOffer: vi.fn(async (_id: number, _answer: OfferAnswer): Promise<Result> => ({
        ok: true,
      })),
      onOfferChanged: passwordsOffer.subscribe,
    },
    prompt: {
      history: vi.fn(async () => []),
      record: vi.fn(async () => {}),
      clearHistory: vi.fn(async () => {}),
      onOpen: open.subscribe,
      onToggle: toggle.subscribe,
      onFieldOfView: fieldOfView.subscribe,
      focusPage: vi.fn(async () => {}),
      coverPage: vi.fn(async (): Promise<string | null> => null),
      uncoverPage: vi.fn(async () => {}),
    },
    scripts: {
      state: vi.fn(async (): Promise<ScriptState | null> => null),
      code: vi.fn(async () => ''),
      runAgain: vi.fn(async () => {}),
      answer: vi.fn(async () => {}),
      onStateChanged: script.subscribe,
    },
    skills: {
      list: vi.fn(async () => options.skills ?? builtins),
      onListChanged: skills.subscribe,
      restorePrevious: vi.fn(async () => {}),
      delete: vi.fn(async () => {}),
      run: vi.fn(async () => ({ ok: true })),
      requestOpen: vi.fn(async () => {}),
      onOpen: openSkills.subscribe,
    },
    stacks: {
      state: vi.fn(async () => options.stacks ?? { current: null, stacks: [], recent: [] }),
      goToNode: vi.fn(async (_nodeId: number) => {}),
      switch: vi.fn(async (_stackId: string) => {}),
      create: vi.fn(async (_folderId?: string) => {}),
      openAddress: vi.fn(async (_url: string) => {}),
      close: vi.fn(async (_stackId: string) => {}),
      openWindow: vi.fn(async (_stackId: string) => {}),
      toMainWindow: vi.fn(async () => {}),
      outline: vi.fn(async (name: string) => `Tab @${name}`),
      pages: vi.fn(async () => options.stackPages ?? []),
      openPage: vi.fn(async (_stackId: string, _nodeId: number) => {}),
      searchIndex: vi.fn(async () => options.stackIndex ?? []),
      coverForOverview: vi.fn(async (): Promise<string | null> => null),
      overviewShown: vi.fn(async (_shown: boolean) => {}),
      move: vi.fn(async (_stackId: string, _index: number) => {}),
      rename: vi.fn(async (_stackId: string, name: string) => name),
      createFolder: vi.fn(async (_name: string, _parentId: string | null) => 'new-folder'),
      renameFolder: vi.fn(async (_folderId: string, _name: string) => {}),
      removeFolder: vi.fn(async (_folderId: string) => {}),
      moveToFolder: vi.fn(async (_items: object, _folderId: string | null) => {}),
      openFolder: vi.fn(async (_folderId: string) => {}),
      setFolderView: vi.fn(async (_folderView: boolean) => {}),
      setLook: vi.fn(async (_stackId: string, _look: object) => {}),
      closeNode: vi.fn(async (_nodeId: number) => {}),
      closeBranch: vi.fn(async (_nodeId: number) => {}),
      undoClose: vi.fn(async (_closedId: number) => {}),
      home: vi.fn(async () => home),
      setHome: vi.fn(async (url: string | null) => {
        home = url
      }),
      setMuted: vi.fn(async (_stackId: string, _muted: boolean) => {}),
      muteAll: vi.fn(async (_muted: boolean) => {}),
      sound: vi.fn(async (): Promise<PageSound[]> => []),
      onSoundChanged: sound.subscribe,
      setBreadcrumbs: vi.fn(async (_breadcrumbs: boolean) => {}),
      placeSearch: vi.fn(async (_box: object) => {}),
      placeEditor: vi.fn(async (_box: object) => {}),
      history: vi.fn(async (_query: string): Promise<RecordedStack[]> => []),
      historyPages: vi.fn(async (_stackId: string): Promise<RecordedPage[]> => []),
      historyPicture: vi.fn(
        async (_stackId: string, _pageId: number): Promise<string | null> => null,
      ),
      historyCovers: vi.fn(async (_stackId: string): Promise<StackCover[]> => []),
      summarizeHistory: vi.fn(async (_stackIds: string[]) => {}),
      restore: vi.fn(async (_stackId: string) => {}),
      restorePage: vi.fn(async (_stackId: string, _pageId: number) => {}),
      openVisited: vi.fn(async (_url: string) => false),
      deleteRecord: vi.fn(async (_stackId: string) => {}),
      requestHistory: vi.fn(async (query: string) => stackHistory.emit(query)),
      onOpenHistory: stackHistory.subscribe,
      system: vi.fn(async () => system),
      openSystemPage: vi.fn(async (page: SystemPageId) =>
        setSystem({
          open: [...system.open.filter((other) => other !== page), page],
          shown: page,
          asked: system.asked + 1,
        }),
      ),
      closeSystemPage: vi.fn(async (page: SystemPageId) => {
        const open = system.open.filter((other) => other !== page)
        const shown = system.shown === page ? (open.at(-1) ?? null) : system.shown
        setSystem({ ...system, open, shown })
      }),
      onSystemChanged: systemChanged.subscribe,
      onChanged: stacks.subscribe,
      onCommand: stackCommand.subscribe,
    },
    feedback: {
      send: vi.fn(async (_text: string): Promise<SendResult> => ({
        via: 'gh',
        url: 'https://github.com/jk09/antimony-browser/issues/1',
      })),
    },
    appearance: {
      get: vi.fn(async () => theme),
      set: vi.fn(async (next: Theme | null) => {
        theme = next
        themeChanged.emit(next)
        return next
      }),
      onChanged: themeChanged.subscribe,
      generate: vi.fn(
        async (_description: string): Promise<CheckedTheme[]> =>
          options.candidates ?? [
            { theme: sampleTheme('Soft daylight'), minTextContrast: 7.1 },
            { theme: sampleTheme('Warm paper'), minTextContrast: 6.4 },
          ],
      ),
      capture: vi.fn(async () => 'data:image/jpeg;base64,AAAA'),
      cancel: vi.fn(async () => {}),
      requestOpen: vi.fn(async (request?: AppearanceOpen) =>
        appearanceOpen.emit(request ?? { description: '' }),
      ),
      onOpen: appearanceOpen.subscribe,
    },
    import: {
      choose: vi.fn(async (): Promise<string | null> => null),
      run: vi.fn(async (_path: string): Promise<ImportResult> => ({
        rows: 0,
        visitsImported: 0,
        pagesCreated: 0,
        pagesUpdated: 0,
        duplicates: 0,
        skipped: { invalid: 0, unsupported: 0 },
        stacksCreated: 0,
        stacksSkipped: 0,
        grouping: 'addresses',
      })),
    },
    welcome: {
      state: vi.fn(async () => ({ done: options.welcomeDone ?? true })),
      setDone: vi.fn(async (done: boolean) => ({ done })),
      requestOpen: vi.fn(async () => welcomeOpen.emit()),
      onOpen: welcomeOpen.subscribe,
    },
  } satisfies AntimonyApi

  window.antimony = api
  return {
    api,
    emit: {
      open: () => open.emit(),
      toggle: () => toggle.emit(),
      fieldOfView: () => fieldOfView.emit(),
      state: state.emit,
      settings: settings.emit,
      skills: skills.emit,
      openSkills: () => openSkills.emit(),
      debugEvent: (event: DebugEvent, label: string) => debugEvent.emit({ event, label }),
      debugToggled: () => debugToggled.emit(),
      navigation: navigation.emit,
      findOpen: () => findOpen.emit(),
      findClosed: () => findClosed.emit(),
      findResult: findResult.emit,
      update: update.emit,
      viewer: viewer.emit,
      script: script.emit,
      historyOpen: historyOpen.emit,
      historyChanged: () => historyChanged.emit(),
      recallOpen: recallOpen.emit,
      mapOpen: () => mapOpen.emit(),
      recallShown: recallShown.emit,
      passwordsOpen: passwordsOpen.emit,
      passwordsOffer: passwordsOffer.emit,
      passwordsChanged: () => passwordsChanged.emit(),
      stacks: stacks.emit,
      stackHistory: stackHistory.emit,
      sound: sound.emit,
      leaveSystem: () => setSystem({ ...system, shown: null }),
      stackCommand: stackCommand.emit,
      welcomeOpen: () => welcomeOpen.emit(),
      themeChanged: themeChanged.emit,
      appearanceOpen: appearanceOpen.emit,
    },
  }
}
