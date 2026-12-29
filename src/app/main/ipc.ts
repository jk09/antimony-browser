import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'

/** IPC between the main process and the chrome UI, handed to features via MainContext. */
export interface ChromeUiIpc {
  /**
   * Handles `ipcRenderer.invoke(channel, ...args)` from the chrome UI. Calls from any other
   * WebContents or frame are rejected. Arguments arrive as `unknown`: validate before use.
   */
  handle(channel: string, handler: (...args: unknown[]) => unknown): void
  /** Sends an event to the chrome UI; dropped if the window is gone. */
  send(channel: string, payload: unknown): void
}

type Handler = (...args: unknown[]) => unknown

export function isFromChromeUi(event: IpcMainInvokeEvent, chromeUi: WebContents): boolean {
  return event.sender === chromeUi && event.senderFrame != null && event.senderFrame.parent === null
}

/**
 * The IPC of every window's chrome UI. A handler answers only the window it was registered for, so
 * what a second window may ask for is exactly what was registered for it.
 */
export function createIpcHub() {
  const windows = new Map<WebContents, Map<string, Handler>>()
  const shared = new Map<string, Handler>()
  const answered = new Set<string>()

  const answer = (channel: string) => {
    if (answered.has(channel)) return
    answered.add(channel)
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      const own = windows.get(event.sender)
      const handler = own?.get(channel) ?? (own && shared.get(channel))
      if (!handler || !isFromChromeUi(event, event.sender)) {
        throw new Error(`Rejected ${channel}: not sent by a chrome UI that may use it`)
      }
      return handler(...args)
    })
  }
  const add = (handlers: Map<string, Handler>, channel: string, handler: Handler) => {
    if (handlers.has(channel)) throw new Error(`${channel} already has a handler`)
    handlers.set(channel, handler)
    answer(channel)
  }
  const sendTo = (chromeUi: WebContents, channel: string, payload: unknown) => {
    if (!chromeUi.isDestroyed()) chromeUi.send(channel, payload)
  }

  return {
    /** The IPC of one window's chrome UI. */
    forWindow(chromeUi: WebContents): ChromeUiIpc {
      const handlers = new Map<string, Handler>()
      windows.set(chromeUi, handlers)
      return {
        handle: (channel, handler) => add(handlers, channel, handler),
        send: (channel, payload) => sendTo(chromeUi, channel, payload),
      }
    },
    /** Answers and reaches the chrome UI of every window, also of those opened later. */
    everyWindow: {
      handle: (channel, handler) => add(shared, channel, handler),
      send: (channel, payload) => {
        for (const chromeUi of windows.keys()) sendTo(chromeUi, channel, payload)
      },
    } satisfies ChromeUiIpc as ChromeUiIpc,
    /** To be called when a window closes: nothing it sends is answered any more. */
    remove(chromeUi: WebContents): void {
      windows.delete(chromeUi)
    },
  }
}
