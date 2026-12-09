import type { Badge, BadgeAction } from '../ipc'

const MAX_TEXT = 300
const MAX_LABEL = 24
const MAX_COORD = 20000
/** A CSS colour as the chrome UI's computed style gives it: hex, rgb(a), hsl(a) or a name. */
const COLOR = /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla)\([0-9.,%\s/-]{1,60}\)|[a-z]{3,20})$/i

const DEFAULT_COLORS: Badge['colors'] = {
  bg: '#ffffff',
  fg: '#16181b',
  line: 'rgba(22, 24, 27, 0.14)',
  accent: '#b8381a',
  error: '#b3261e',
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isCoord = (value: unknown, min: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= MAX_COORD

const isAction = (value: unknown): value is BadgeAction => value === 'open' || value === 'stop'

/** Throws a TypeError unless `value` is a badge (or null: hide it). */
export function parseBadge(value: unknown): Badge | null {
  if (value === null) return null
  const fail = () => {
    throw new TypeError('expected a badge { state, text, action, rect, colors } or null')
  }
  if (!isRecord(value)) return fail()
  const { state, text, action, rect, colors } = value
  if (state !== 'running' && state !== 'done' && state !== 'error' && state !== 'ready') {
    return fail()
  }
  if (typeof text !== 'string' || text.length > MAX_TEXT) return fail()
  let parsedAction: Badge['action'] = null
  if (action !== null) {
    if (!isRecord(action) || !isAction(action['kind'])) return fail()
    const label = action['label']
    if (typeof label !== 'string' || label.length > MAX_LABEL) return fail()
    parsedAction = { kind: action['kind'], label }
  }
  if (!isRecord(rect)) return fail()
  const { x, y, width, height } = rect
  if (!isCoord(x, 0) || !isCoord(y, 0) || !isCoord(width, 1) || !isCoord(height, 1)) {
    return fail()
  }
  if (!isRecord(colors)) return fail()
  // A colour it can't check (a theme's newer syntax) falls back to the default one.
  const parsedColors = { ...DEFAULT_COLORS }
  for (const name of Object.keys(DEFAULT_COLORS) as (keyof Badge['colors'])[]) {
    const color = colors[name]
    if (typeof color === 'string' && COLOR.test(color.trim())) parsedColors[name] = color.trim()
  }
  return {
    state,
    text,
    action: parsedAction,
    rect: { x, y, width, height },
    colors: parsedColors,
  }
}

/** What a click asked for, from the badge page's fragment (`#<n>-open`), or null. */
export function badgeActionOf(url: string): BadgeAction | null {
  const match = /#\d+-(open|stop)$/.exec(url)
  return match && isAction(match[1]) ? match[1] : null
}

/**
 * The badge's own document, loaded as a data: URL into a sandboxed view without preload. Main
 * fills it in with `render(badge)` (JSON); a click sets the fragment, which main reads. Its CSP
 * allows nothing but its inline style and script.
 */
export const BADGE_HTML = `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>
html,body{margin:0;height:100%;background:transparent;overflow:hidden;font:12px system-ui,sans-serif}
#b{box-sizing:border-box;height:100%;display:flex;align-items:center;gap:8px;padding:0 4px 0 10px;border:1px solid var(--line);border-radius:999px;background:var(--bg);color:var(--fg);user-select:none}
#b.open{cursor:pointer}
#t{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#d{flex:none;width:7px;height:7px;border-radius:50%;background:var(--accent)}
.done #d{background:var(--line)}
.error #d{background:var(--error)}
.running #d{animation:p 1.2s ease-in-out infinite}
@keyframes p{50%{opacity:.25}}
@media (prefers-reduced-motion:reduce){.running #d{animation:none}}
#a{flex:none;font:inherit;border:0;border-radius:999px;padding:2px 9px;background:var(--line);color:var(--fg);cursor:pointer}
#a[hidden]{display:none}
</style></head>
<body><div id="b" role="status" aria-live="polite"><span id="d"></span><span id="t"></span><button id="a" type="button" hidden></button></div>
<script>
let n = 0
let action = null
const b = document.getElementById('b')
const a = document.getElementById('a')
const ask = (kind) => { location.hash = (++n) + '-' + kind }
function render(s) {
  b.className = s.state + (s.action && s.action.kind === 'open' ? ' open' : '')
  for (const [k, v] of Object.entries(s.colors)) b.style.setProperty('--' + k, v)
  document.getElementById('t').textContent = s.text
  action = s.action
  a.hidden = !action
  a.textContent = action ? action.label : ''
}
a.addEventListener('click', (e) => { e.stopPropagation(); if (action) ask(action.kind) })
b.addEventListener('click', () => { if (action && action.kind === 'open') ask('open') })
</script></body></html>`
