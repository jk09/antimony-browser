import { ipcRenderer } from 'electron'
import { channels, type FindApi } from './ipc'

const subscribe =
  <T>(channel: string) =>
  (listener: (value: T) => void) => {
    const wrapped = (_: unknown, value: T) => listener(value)
    ipcRenderer.on(channel, wrapped)
    return () => ipcRenderer.off(channel, wrapped)
  }

export const findBridge: FindApi = {
  search: (text) => ipcRenderer.invoke(channels.search, text),
  step: (direction) => ipcRenderer.invoke(channels.step, direction),
  close: () => ipcRenderer.invoke(channels.close),
  onOpen: subscribe(channels.open),
  onClosed: subscribe(channels.closed),
  onResultChanged: subscribe(channels.resultChanged),
}
