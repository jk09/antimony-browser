import { ipcRenderer } from 'electron'
import { channels, type BadgeAction, type PromptApi } from './ipc'

export const promptBridge: PromptApi = {
  history: () => ipcRenderer.invoke(channels.history),
  record: (entry) => ipcRenderer.invoke(channels.record, entry),
  clearHistory: () => ipcRenderer.invoke(channels.clearHistory),
  onOpen: (listener) => {
    const wrapped = () => listener()
    ipcRenderer.on(channels.open, wrapped)
    return () => ipcRenderer.off(channels.open, wrapped)
  },
  onToggle: (listener) => {
    const wrapped = () => listener()
    ipcRenderer.on(channels.toggle, wrapped)
    return () => ipcRenderer.off(channels.toggle, wrapped)
  },
  onShowResult: (listener) => {
    const wrapped = () => listener()
    ipcRenderer.on(channels.showResult, wrapped)
    return () => ipcRenderer.off(channels.showResult, wrapped)
  },
  setBadge: (badge) => ipcRenderer.invoke(channels.setBadge, badge),
  onBadgeAction: (listener) => {
    const wrapped = (_: unknown, action: BadgeAction) => listener(action)
    ipcRenderer.on(channels.badgeAction, wrapped)
    return () => ipcRenderer.off(channels.badgeAction, wrapped)
  },
  coverPage: () => ipcRenderer.invoke(channels.coverPage),
  uncoverPage: () => ipcRenderer.invoke(channels.uncoverPage),
  focusPage: () => ipcRenderer.invoke(channels.focusPage),
}
