import type { AgentApi } from '../features/agent/ipc'
import type { AppearanceApi } from '../features/appearance/ipc'
import type { FeedbackApi } from '../features/feedback/ipc'
import type { FindApi } from '../features/find/ipc'
import type { HistoryApi } from '../features/history/ipc'
import type { ImportApi } from '../features/import/ipc'
import type { MenuApi } from '../features/menu/ipc'
import type { NavigationApi } from '../features/navigation/ipc'
import type { PasswordsApi } from '../features/passwords/ipc'
import type { PromptApi } from '../features/prompt/ipc'
import type { ScriptsApi } from '../features/scripts/ipc'
import type { SkillsApi } from '../features/skills/ipc'
import type { StacksApi } from '../features/stacks/ipc'
import type { UpdateApi } from '../features/update/ipc'
import type { ViewerApi } from '../features/viewer/ipc'
import type { WelcomeApi } from '../features/welcome/ipc'

/**
 * The API the preload script exposes to the chrome UI as `window.antimony`.
 * Each feature adds one key, typed by the interface in its `ipc.ts`.
 */
export interface AntimonyApi {
  /** Versions of the embedded runtimes. */
  versions: { chrome: string; electron: string }
  agent: AgentApi
  appearance: AppearanceApi
  feedback: FeedbackApi
  find: FindApi
  history: HistoryApi
  import: ImportApi
  menu: MenuApi
  navigation: NavigationApi
  passwords: PasswordsApi
  prompt: PromptApi
  scripts: ScriptsApi
  skills: SkillsApi
  stacks: StacksApi
  update: UpdateApi
  viewer: ViewerApi
  welcome: WelcomeApi
}
