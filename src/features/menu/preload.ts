import { ipcRenderer } from 'electron'
import { channels, type MenuApi } from './ipc'

export const menuBridge: MenuApi = {
  items: () => ipcRenderer.invoke(channels.items),
  run: (path) => ipcRenderer.invoke(channels.run, path),
  barOpening: () => ipcRenderer.invoke(channels.barOpening),
  barPlace: (box) => ipcRenderer.invoke(channels.barPlace, box),
  barPick: (path) => ipcRenderer.invoke(channels.barPick, path),
  barLeave: () => ipcRenderer.invoke(channels.barLeave),
}
