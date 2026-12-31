/// <reference lib="dom" />
// The document a script runs in. Pure: no electron, Node or React imports.

/**
 * Nothing is allowed but the script and style in the document itself, and pictures the script makes.
 * No `unsafe-eval`, frames, workers, forms or connections. One of several locks (main/seal.ts).
 */
export const contentPolicy = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "webrtc 'block'",
].join('; ')

/**
 * The chrome UI's colours a result can use, as CSS variables of the same names; `stack-blue` and the
 * like are just `--blue` there.
 */
export const themeColors = [
  'panel-bg',
  'card-bg',
  'field-border',
  'text',
  'muted',
  'accent',
  'accent-text',
  'focus',
  'error',
  'ok',
  'stack-blue',
  'stack-orange',
  'stack-green',
  'stack-purple',
  'stack-red',
  'stack-teal',
  'stack-gold',
  'stack-pink',
] as const
export type ThemeColors = Partial<Record<(typeof themeColors)[number], string>>

const COLOR = /^(#[\da-f]{3,8}|rgba?\([\d\s.,%/]+\))$/i

/** Keeps the known names with a plain colour as value: it becomes part of the document's style. */
export function parseColors(value: unknown): ThemeColors {
  const colors: ThemeColors = {}
  if (typeof value !== 'object' || value === null) return colors
  for (const name of themeColors) {
    const color = (value as Record<string, unknown>)[name]
    if (typeof color === 'string' && COLOR.test(color.trim())) colors[name] = color.trim()
  }
  return colors
}

/** JSON that can stand in a <script>: no `<` ends the element early. */
const embedded = (value: unknown) =>
  JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029')

/**
 * Runs in the page before the script. Self-contained: it is serialized with toString. The script's
 * calls wait in a queue that main empties (`next`) and answers (`reply`), so the page needs no way
 * to call main. The script can break all of this; that only stops it from getting answers.
 */
function start(args: { code: string; params: Record<string, string> }) {
  interface Waiting {
    resolve(value: unknown): void
    reject(error: Error): void
  }
  const queue: { id: number; name: string; args: unknown }[] = []
  const waiting = new Map<number, Waiting>()
  let wake: ((requests: unknown[]) => void) | null = null
  let ids = 0
  const page = window as unknown as Record<string, unknown>
  const send = (name: string, given: unknown = {}) => {
    queue.push({ id: ++ids, name, args: given })
    const id = ids
    wake?.(queue.splice(0))
    wake = null
    return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }))
  }
  const say = (error: unknown) =>
    error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  const fail = (error: unknown) => void send('failed', { message: say(error).slice(0, 2000) })
  page['__antimony'] = {
    next: () => (queue.length > 0 ? queue.splice(0) : new Promise((resolve) => (wake = resolve))),
    reply(id: number, value: unknown, error: string | null) {
      const call = waiting.get(id)
      waiting.delete(id)
      if (error === null) call?.resolve(value)
      else call?.reject(new Error(error))
    },
  }
  page['browser'] = Object.freeze({
    history: Object.freeze({ visits: (period: unknown) => send('history.visits', period) }),
    bookmarks: Object.freeze({ list: () => send('bookmarks.list') }),
    tabs: Object.freeze({
      list: () => send('tabs.list'),
      open: (url: unknown) => send('tabs.open', { url }),
    }),
    page: Object.freeze({ read: () => send('page.read') }),
    change: (list: unknown) => send('change', { list }),
    files: Object.freeze({ save: (file: unknown) => send('files.save', file) }),
  })
  page['params'] = Object.freeze(args.params)
  // Printing would open the system's dialog.
  page['print'] = () => {}
  window.addEventListener('error', (event) => fail(event.error ?? event.message))
  window.addEventListener('unhandledrejection', (event) => fail(event.reason))
  page['__run'] = (script: () => Promise<unknown>) => {
    script().then(() => send('done'), fail)
  }
  const element = document.createElement('script')
  element.textContent = `__run(async () => {\n${args.code}\n})`
  document.body.append(element)
}

const style = `
:root { color-scheme: light dark; }
html, body { margin: 0; min-height: 100%; }
body { box-sizing: border-box; padding: 16px; background: var(--card-bg, #fff); color: var(--text, #111);
  font: 14px/1.5 system-ui, sans-serif; }
a { color: var(--accent); }
svg { max-width: 100%; }
svg a, [data-url] { cursor: pointer; }
table { border-collapse: collapse; }
th, td { padding: 4px 8px; border-bottom: 1px solid var(--field-border, #888); text-align: left; }`

/** The sealed page's document: the theme's colours, the functions and the script. */
export function scriptDocument({
  code,
  colors,
  params = {},
}: {
  code: string
  colors: ThemeColors
  params?: Record<string, string>
}): string {
  const variables = Object.entries(colors)
    .map(([name, color]) => `--${name.replace('stack-', '')}: ${color};`)
    .join(' ')
  return `<!doctype html><html><head><meta charset="utf-8"><title>Script</title><style>:root { ${variables} }${style}</style></head><body><script>(${start.toString()})(${embedded({ code, params })})</script></body></html>`
}
