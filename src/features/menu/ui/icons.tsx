import type { ReactNode } from 'react'
import type { FolderName } from '../shared/ribbon'

const icon = (drawing: ReactNode) => (
  <svg
    viewBox="0 0 16 16"
    width="18"
    height="18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    {drawing}
  </svg>
)

/** The ribbon's icons: thin lines in the text's colour. */
export const icons = {
  back: icon(<path d="M13.5 8h-11M7 3.5L2.5 8 7 12.5" />),
  forward: icon(<path d="M2.5 8h11M9 3.5L13.5 8 9 12.5" />),
  reload: icon(<path d="M13 8a5 5 0 1 1-1.6-3.7L13 5.8M13 2.6v3.2H9.8" />),
  stop: icon(<path d="M3.5 3.5l9 9m0-9l-9 9" />),
  newTab: icon(<path d="M8 2.5v11M2.5 8h11" />),
  allTabs: icon(
    <path d="M2.5 2.5h4.5v4.5H2.5zM9 2.5h4.5v4.5H9zM2.5 9h4.5v4.5H2.5zM9 9h4.5v4.5H9z" />,
  ),
  zoomIn: icon(
    <>
      <circle cx="6.8" cy="6.8" r="4.6" />
      <path d="M10.2 10.2L14 14M4.8 6.8h4M6.8 4.8v4" />
    </>,
  ),
  zoomOut: icon(
    <>
      <circle cx="6.8" cy="6.8" r="4.6" />
      <path d="M10.2 10.2L14 14M4.8 6.8h4" />
    </>,
  ),
  /** A speaker with waves (playing), bare (nothing plays) or crossed out (muted). */
  playing: icon(
    <path d="M2 6h2.6L8 3v10l-3.4-3H2zM10.4 5.8a3.2 3.2 0 0 1 0 4.4M12.2 4a5.8 5.8 0 0 1 0 8" />,
  ),
  silent: icon(<path d="M2 6h2.6L8 3v10l-3.4-3H2z" />),
  muted: icon(<path d="M2 6h2.6L8 3v10l-3.4-3H2zM10.5 6l4 4m0-4l-4 4" />),
  /** An arrow down to a line: a newer version to download. */
  update: icon(<path d="M8 2.5v8M4.5 7L8 10.5 11.5 7M3 13.5h10" />),
  viewer: icon(<path d="M2.5 3.5h11M2.5 6.5h11M2.5 9.5h11M2.5 12.5h6" />),
}

export const folderIcons: Record<FolderName, ReactNode> = {
  tabs: icon(<path d="M4.5 4.5v-2h9v9h-2M2.5 4.5h9v9h-9z" />),
  page: icon(<path d="M3.5 1.8h5.7l3.3 3.3v9.1h-9zM9 2v3.3h3.3" />),
  edit: icon(<path d="M2.8 13.2l.7-3L10.7 3a1.6 1.6 0 0 1 2.3 2.3l-7.2 7.2zM9.4 4.3l2.3 2.3" />),
  assistant: icon(<path d="M2.5 3h11v8H8l-3 2.6V11H2.5z" />),
  view: icon(
    <>
      <path d="M1.5 8s2.4-4.2 6.5-4.2S14.5 8 14.5 8s-2.4 4.2-6.5 4.2S1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="1.9" />
    </>,
  ),
  more: icon(<path d="M3.5 8h.01M8 8h.01M12.5 8h.01" strokeWidth="2.2" />),
}

export const chevron = (
  <svg
    className="ribbon-chevron"
    viewBox="0 0 8 8"
    width="8"
    height="8"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.2"
    strokeLinecap="round"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M1.5 3L4 5.5 6.5 3" />
  </svg>
)
