import { ipcRenderer } from 'electron'
import { channels, type ScriptsApi, type ScriptState } from './ipc'

export const scriptsBridge: ScriptsApi = {
  state: () => ipcRenderer.invoke(channels.state),
  code: () => ipcRenderer.invoke(channels.code),
  runAgain: () => ipcRenderer.invoke(channels.runAgain),
  answer: (id, allow) => ipcRenderer.invoke(channels.answer, id, allow),
  onStateChanged: (listener) => {
    const wrapped = (_: unknown, state: ScriptState | null) => listener(state)
    ipcRenderer.on(channels.stateChanged, wrapped)
    return () => ipcRenderer.off(channels.stateChanged, wrapped)
  },
}
