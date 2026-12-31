import type { ReactNode } from 'react'

const icon = (drawing: ReactNode, size = 14) => (
  <svg
    viewBox="0 0 16 16"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.3"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    {drawing}
  </svg>
)

/** Thin lines in the text's colour, like the ribbon's icons. */
export const pageIcon = icon(<path d="M2 3.5h12v9.5H2zM2 6.3h12" />)
export const fileIcon = icon(<path d="M9.5 2H4v12h8.5V5zM9.5 2v3h3" />)
export const chevronDown = icon(<path d="M4 6l4 4 4-4" />, 12)
export const chevronRight = icon(<path d="M6 4l4 4-4 4" />, 12)
export const check = icon(<path d="M3 8.5l3.2 3L13 4.5" />, 12)
