import { ipcRenderer } from 'electron'
import {
  channels,
  type PageSound,
  type StackCommand,
  type StacksApi,
  type StacksState,
  type SystemState,
} from './ipc'

export const stacksBridge: StacksApi = {
  state: () => ipcRenderer.invoke(channels.state),
  goToNode: (nodeId) => ipcRenderer.invoke(channels.goToNode, nodeId),
  switch: (stackId) => ipcRenderer.invoke(channels.switch, stackId),
  create: (folderId) => ipcRenderer.invoke(channels.create, folderId),
  openAddress: (url) => ipcRenderer.invoke(channels.openAddress, url),
  close: (stackId) => ipcRenderer.invoke(channels.close, stackId),
  openWindow: (stackId) => ipcRenderer.invoke(channels.openWindow, stackId),
  toMainWindow: () => ipcRenderer.invoke(channels.toMainWindow),
  outline: (name) => ipcRenderer.invoke(channels.outline, name),
  pages: () => ipcRenderer.invoke(channels.pages),
  openPage: (stackId, nodeId) => ipcRenderer.invoke(channels.openPage, { stackId, nodeId }),
  searchIndex: () => ipcRenderer.invoke(channels.searchIndex),
  requestOverview: () => ipcRenderer.invoke(channels.requestOverview),
  coverForOverview: () => ipcRenderer.invoke(channels.coverForOverview),
  overviewShown: (shown) => ipcRenderer.invoke(channels.overviewShown, shown),
  move: (stackId, index) => ipcRenderer.invoke(channels.move, { stackId, index }),
  rename: (stackId, name) => ipcRenderer.invoke(channels.rename, { stackId, name }),
  createFolder: (name, parentId) => ipcRenderer.invoke(channels.createFolder, { name, parentId }),
  renameFolder: (folderId, name) => ipcRenderer.invoke(channels.renameFolder, { folderId, name }),
  removeFolder: (folderId) => ipcRenderer.invoke(channels.removeFolder, folderId),
  moveToFolder: ({ stackIds, folderIds }, folderId) =>
    ipcRenderer.invoke(channels.moveToFolder, { stackIds, folderIds, folderId }),
  openFolder: (folderId) => ipcRenderer.invoke(channels.openFolder, folderId),
  setFolderView: (folderView) => ipcRenderer.invoke(channels.setFolderView, folderView),
  setLook: (stackId, look) => ipcRenderer.invoke(channels.setLook, { stackId, ...look }),
  closeNode: (nodeId) => ipcRenderer.invoke(channels.closeNode, nodeId),
  closeBranch: (nodeId) => ipcRenderer.invoke(channels.closeBranch, nodeId),
  undoClose: (closedId) => ipcRenderer.invoke(channels.undoClose, closedId),
  home: () => ipcRenderer.invoke(channels.home),
  setHome: (url) => ipcRenderer.invoke(channels.setHome, url),
  setMuted: (stackId, muted) => ipcRenderer.invoke(channels.setMuted, { stackId, muted }),
  muteAll: (muted) => ipcRenderer.invoke(channels.muteAll, muted),
  sound: () => ipcRenderer.invoke(channels.sound),
  onSoundChanged: (listener) => {
    const wrapped = (_: unknown, pages: PageSound[]) => listener(pages)
    ipcRenderer.on(channels.soundChanged, wrapped)
    return () => ipcRenderer.off(channels.soundChanged, wrapped)
  },
  setBreadcrumbs: (breadcrumbs) => ipcRenderer.invoke(channels.setBreadcrumbs, breadcrumbs),
  placeSearch: (box) => ipcRenderer.invoke(channels.placeSearch, box),
  history: (query) => ipcRenderer.invoke(channels.history, query),
  historyPages: (stackId) => ipcRenderer.invoke(channels.historyPages, stackId),
  historyPicture: (stackId, pageId) =>
    ipcRenderer.invoke(channels.historyPicture, { stackId, pageId }),
  historyCovers: (stackId) => ipcRenderer.invoke(channels.historyCovers, stackId),
  summarizeHistory: (stackIds) => ipcRenderer.invoke(channels.summarizeHistory, stackIds),
  restore: (stackId) => ipcRenderer.invoke(channels.restore, stackId),
  restorePage: (stackId, pageId) => ipcRenderer.invoke(channels.restorePage, { stackId, pageId }),
  openVisited: (url) => ipcRenderer.invoke(channels.openVisited, url),
  deleteRecord: (stackId) => ipcRenderer.invoke(channels.deleteRecord, stackId),
  requestHistory: (query) => ipcRenderer.invoke(channels.requestHistory, query),
  onOpenHistory: (listener) => {
    const wrapped = (_: unknown, query: string) => listener(query)
    ipcRenderer.on(channels.openHistory, wrapped)
    return () => ipcRenderer.off(channels.openHistory, wrapped)
  },
  system: () => ipcRenderer.invoke(channels.system),
  openSystemPage: (page) => ipcRenderer.invoke(channels.openSystemPage, page),
  closeSystemPage: (page) => ipcRenderer.invoke(channels.closeSystemPage, page),
  onSystemChanged: (listener) => {
    const wrapped = (_: unknown, state: SystemState) => listener(state)
    ipcRenderer.on(channels.systemChanged, wrapped)
    return () => ipcRenderer.off(channels.systemChanged, wrapped)
  },
  onChanged: (listener) => {
    const wrapped = (_: unknown, state: StacksState) => listener(state)
    ipcRenderer.on(channels.stateChanged, wrapped)
    return () => ipcRenderer.off(channels.stateChanged, wrapped)
  },
  onCommand: (listener) => {
    const wrapped = (_: unknown, command: StackCommand) => listener(command)
    ipcRenderer.on(channels.command, wrapped)
    return () => ipcRenderer.off(channels.command, wrapped)
  },
}
