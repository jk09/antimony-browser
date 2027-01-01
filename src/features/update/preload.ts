import { ipcRenderer } from 'electron'
import { channels, type UpdateApi, type UpdateState } from './ipc'

export const updateBridge: UpdateApi = {
  state: () => ipcRenderer.invoke(channels.state),
  run: () => ipcRenderer.invoke(channels.run),
  onStateChanged: (listener) => {
    const wrapped = (_: unknown, state: UpdateState) => listener(state)
    ipcRenderer.on(channels.stateChanged, wrapped)
    return () => ipcRenderer.off(channels.stateChanged, wrapped)
  },
}
