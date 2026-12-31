import type { CSSProperties, ReactNode } from 'react'
import type { StackIconName, StackLook } from '../ipc'

/** Drawn in a 16-unit box with a 1.5 stroke in the current colour. */
const shapes: Record<StackIconName, ReactNode> = {
  star: <path d="M8 2l1.8 3.9 4.2.5-3.1 2.9.8 4.2L8 11.4l-3.7 2.1.8-4.2L2 6.4l4.2-.5z" />,
  leaf: <path d="M3 13L9 7M4.2 11.8C1.8 6.5 6 2.5 13.5 2.5c0 7.5-4 11.7-9.3 9.3z" />,
  book: (
    <path d="M8 4.5C6.5 3.3 4.5 3 2 3v9.5c2.5 0 4.5.3 6 1.5 1.5-1.2 3.5-1.5 6-1.5V3c-2.5 0-4.5.3-6 1.5zV14" />
  ),
  cup: (
    <path d="M3 5.5h8V10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3zM11 6.5h1a1.75 1.75 0 0 1 0 3.5h-1M5.5 3.5v-1M8.5 3.5v-1" />
  ),
  globe: (
    <path d="M2 8a6 6 0 1 0 12 0A6 6 0 1 0 2 8h12M8 2c-3.3 3.5-3.3 8.5 0 12 3.3-3.5 3.3-8.5 0-12" />
  ),
  bolt: <path d="M9 1.5L3.5 9H8l-1 5.5L12.5 7H8z" />,
  moon: <path d="M13.5 9.5A6 6 0 1 1 6.5 2.5a5 5 0 0 0 7 7z" />,
  flag: <path d="M3.5 14.5V2.5h9.5l-2.5 3.25L13 9H3.5" />,
  music: (
    <path d="M6 12V3.5l7-1.5v8.5M2.5 12a1.75 1.75 0 1 0 3.5 0 1.75 1.75 0 1 0-3.5 0M9.5 10.5a1.75 1.75 0 1 0 3.5 0 1.75 1.75 0 1 0-3.5 0" />
  ),
  flask: (
    <path d="M5.5 2h5M6.5 2v4.5L2.75 13a.7.7 0 0 0 .6 1h9.3a.7.7 0 0 0 .6-1L9.5 6.5V2M4.8 10h6.4" />
  ),
  cloud: <path d="M4.5 12.5a3 3 0 0 1-.2-6 4 4 0 0 1 7.7 1 2.5 2.5 0 0 1-.5 5z" />,
  key: <path d="M2 11a3 3 0 1 0 6 0 3 3 0 1 0-6 0M7.2 8.8L13.5 2.5M10.5 5.5l2.5 2.5" />,
  chart: <path d="M3 13.5V9M8 13.5v-11M13 13.5V6" />,
  heart: <path d="M8 13.5C3.5 10.5 2 8.5 2 6a3 3 0 0 1 6-1 3 3 0 0 1 6 1c0 2.5-1.5 4.5-6 7.5z" />,
  camera: (
    <path d="M2 5h3l1.2-2h3.6L11 5h3v8H2zM5.75 8.75a2.25 2.25 0 1 0 4.5 0 2.25 2.25 0 1 0-4.5 0" />
  ),
  pin: (
    <path d="M8 14.5C4.5 10.8 3.25 8.8 3.25 6.5a4.75 4.75 0 0 1 9.5 0c0 2.3-1.25 4.3-4.75 8zM6.5 6.5a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0" />
  ),
  sun: (
    <path d="M5.25 8a2.75 2.75 0 1 0 5.5 0 2.75 2.75 0 1 0-5.5 0M8 1.5v1M8 13.5v1M1.5 8h1M13.5 8h1M3.4 3.4l.7.7M11.9 11.9l.7.7M3.4 12.6l.7-.7M11.9 4.1l.7-.7" />
  ),
  code: <path d="M5 4.5L1.5 8 5 11.5M11 4.5L14.5 8 11 11.5M9 3L7 13" />,
  anchor: (
    <path d="M8 5.5v8.5M2.5 8.5C2.5 12 5 14 8 14s5.5-2 5.5-5.5M5.5 8h5M6.25 3.75a1.75 1.75 0 1 0 3.5 0 1.75 1.75 0 1 0-3.5 0" />
  ),
  chat: <path d="M2 3h12v8H8l-3.5 3v-3H2z" />,
  drop: <path d="M8 1.8c3 3.6 4.5 5.7 4.5 7.9a4.5 4.5 0 0 1-9 0C3.5 7.5 5 5.4 8 1.8z" />,
  case: <path d="M2 5.5h12v8H2zM5.5 5.5v-2.5h5v2.5M2 9h12" />,
  bell: (
    <path d="M3 11.5c1.2-1.2 1.2-2.5 1.2-4.5a3.8 3.8 0 0 1 7.6 0c0 2 0 3.3 1.2 4.5zM6.5 14h3" />
  ),
  cart: <path d="M1.5 2.5h2l1.7 7.5h7l1.3-5.5H4M5.75 13.25h.01M11.5 13.25h.01" />,
}

const gear = (
  <path d="M5.5 8a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M3.75 8a4.25 4.25 0 1 0 8.5 0 4.25 4.25 0 1 0-8.5 0M8 1.75v2M8 12.25v2M1.75 8h2M12.25 8h2M3.6 3.6L5 5M11 11l1.4 1.4M3.6 12.4L5 11M11 5l1.4-1.4" />
)

/**
 * A stack's icon on a tile of its colour: the one the user chose, else its site's own (in a frame of
 * the colour), else the site's first letter. Decoration: name the stack next to it.
 */
export function StackBadge({
  color,
  icon,
  siteIcon,
  letter,
  system = false,
}: StackLook & {
  /** The stack of the browser's own pages: a grey gear, which no other stack can have. */
  system?: boolean | undefined
}) {
  // The globe until a new tab has a page.
  const shape = system ? gear : icon ? shapes[icon] : siteIcon || letter ? null : shapes.globe
  return (
    <span
      className="stack-badge"
      data-color={system ? 'system' : color}
      data-icon={system ? 'gear' : (icon ?? (siteIcon ? 'site' : letter ? 'letter' : 'globe'))}
      // Drawn by the style sheet: as text it would be part of the tab's name.
      data-letter={shape || siteIcon ? undefined : letter}
      style={
        { '--stack-color': system ? 'var(--muted)' : `var(--stack-${color})` } as CSSProperties
      }
      aria-hidden="true"
    >
      {!shape && siteIcon && <img src={siteIcon} alt="" draggable={false} />}
      {shape && (
        <svg
          viewBox="0 0 16 16"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          focusable="false"
        >
          {shape}
        </svg>
      )}
    </span>
  )
}
