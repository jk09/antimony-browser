import { ipcRenderer } from 'electron'
import { channels, type OpenRequest, type PasswordsApi, type SaveOffer } from './ipc'

export const passwordsBridge: PasswordsApi = {
  menu: () => ipcRenderer.invoke(channels.menu),
  status: () => ipcRenderer.invoke(channels.status),
  list: () => ipcRenderer.invoke(channels.list),
  save: (login) => ipcRenderer.invoke(channels.save, login),
  delete: (id) => ipcRenderer.invoke(channels.delete, id),
  reveal: (ref) => ipcRenderer.invoke(channels.reveal, ref),
  copy: (ref) => ipcRenderer.invoke(channels.copy, ref),
  generate: () => ipcRenderer.invoke(channels.generate),
  unlock: (masterPassword) => ipcRenderer.invoke(channels.unlock, masterPassword),
  lock: () => ipcRenderer.invoke(channels.lock),
  answerOffer: (id, answer) => ipcRenderer.invoke(channels.answerOffer, id, answer),
  onOfferChanged: (listener) => {
    const wrapped = (_: unknown, offer: SaveOffer | null) => listener(offer)
    ipcRenderer.on(channels.offerChanged, wrapped)
    return () => ipcRenderer.off(channels.offerChanged, wrapped)
  },
  requestOpen: () => ipcRenderer.invoke(channels.requestOpen),
  onOpen: (listener) => {
    const wrapped = (_: unknown, request: OpenRequest) => listener(request)
    ipcRenderer.on(channels.open, wrapped)
    return () => ipcRenderer.off(channels.open, wrapped)
  },
  onListChanged: (listener) => {
    const wrapped = () => listener()
    ipcRenderer.on(channels.listChanged, wrapped)
    return () => ipcRenderer.off(channels.listChanged, wrapped)
  },
}
