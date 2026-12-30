import { app, webContents, type Session, type WebContents } from 'electron'

/**
 * Calls `listener` for every web page of the browsing session: those there are and those opened
 * later. A listener for `web-contents-created` alone misses the first tab, which stacks opens at
 * startup before the features after it are registered.
 */
export function onWebPage(browsingSession: Session, listener: (page: WebContents) => void): void {
  const seen = (page: WebContents) => {
    if (page.session === browsingSession) listener(page)
  }
  webContents.getAllWebContents().forEach(seen)
  app.on('web-contents-created', (_event, page) => seen(page))
}
