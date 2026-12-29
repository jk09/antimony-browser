/**
 * Electron's default user agent without the app's and Electron's own product tokens, i.e. what
 * Chrome sends for the same engine. Sites such as WhatsApp Web turn browsers they don't know away.
 * The Chromium version stays the real one. ADR 0035.
 */
export function browserUserAgent(electronDefault: string): string {
  return electronDefault
    .replace(/(\(KHTML, like Gecko\)) .*?(?=Chrome\/)/, '$1 ')
    .replace(/ Electron\/\S+/, '')
}
