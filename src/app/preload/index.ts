import { contextBridge } from 'electron'
import { agentBridge } from '../../features/agent/preload'
import { appearanceBridge } from '../../features/appearance/preload'
import { feedbackBridge } from '../../features/feedback/preload'
import { findBridge } from '../../features/find/preload'
import { historyBridge } from '../../features/history/preload'
import { importBridge } from '../../features/import/preload'
import { menuBridge } from '../../features/menu/preload'
import { navigationBridge } from '../../features/navigation/preload'
import { passwordsBridge } from '../../features/passwords/preload'
import { promptBridge } from '../../features/prompt/preload'
import { scriptsBridge } from '../../features/scripts/preload'
import { skillsBridge } from '../../features/skills/preload'
import { stacksBridge } from '../../features/stacks/preload'
import { updateBridge } from '../../features/update/preload'
import { viewerBridge } from '../../features/viewer/preload'
import { welcomeBridge } from '../../features/welcome/preload'
import type { AntimonyApi } from '../../shared/api'

// Features add their bridge here, one key each (see src/features/CLAUDE.md).
const api: AntimonyApi = {
  versions: { chrome: process.versions.chrome, electron: process.versions.electron },
  agent: agentBridge,
  appearance: appearanceBridge,
  feedback: feedbackBridge,
  find: findBridge,
  history: historyBridge,
  import: importBridge,
  menu: menuBridge,
  navigation: navigationBridge,
  passwords: passwordsBridge,
  prompt: promptBridge,
  scripts: scriptsBridge,
  skills: skillsBridge,
  stacks: stacksBridge,
  update: updateBridge,
  viewer: viewerBridge,
  welcome: welcomeBridge,
}

contextBridge.exposeInMainWorld('antimony', api)
