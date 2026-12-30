import { ipcRenderer } from 'electron'
import { channels, type ViewerApi, type ViewerState } from './ipc'

export const viewerBridge: ViewerApi = {
  state: () => ipcRenderer.invoke(channels.state),
  toggle: () => ipcRenderer.invoke(channels.toggle),
  update: (settings) => ipcRenderer.invoke(channels.update, settings),
  onStateChanged: (listener) => {
    const wrapped = (_: unknown, state: ViewerState) => listener(state)
    ipcRenderer.on(channels.stateChanged, wrapped)
    return () => ipcRenderer.off(channels.stateChanged, wrapped)
  },
}
