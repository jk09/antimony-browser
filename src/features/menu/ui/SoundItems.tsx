import { useState } from 'react'
import type { PageSound } from '../../stacks/ipc'
import { icons } from './icons'

/** The pages of all tabs that play sound, muted or not; a click mutes or unmutes one and leaves the list open. */
export function SoundItems({
  pages,
  onMute,
}: {
  pages: PageSound[]
  onMute: (page: PageSound, muted: boolean) => void
}) {
  // A page that stops playing keeps its row until the list is closed, so rows don't move under the pointer.
  const [listed, setListed] = useState<ReadonlySet<string>>(new Set())
  const started = pages.filter((page) => page.audible && !listed.has(page.stackId))
  if (started.length > 0) setListed(new Set([...listed, ...started.map((page) => page.stackId)]))
  const shown = pages.filter((page) => listed.has(page.stackId))
  return (
    <>
      {shown.length === 0 && <p className="sound-none">No page plays sound.</p>}
      {shown.map((page) => {
        const state = page.muted ? 'muted' : page.audible ? 'playing' : 'silent'
        return (
          <button
            key={page.stackId}
            type="button"
            role="menuitemcheckbox"
            className={`sound-page ${state}`}
            aria-checked={page.muted}
            aria-label={`Mute ${page.title}, ${page.name || 'New tab'}, ${state}`}
            title={`${page.title} – click to ${page.muted ? 'unmute' : 'mute'}`}
            tabIndex={-1}
            onPointerMove={(event) => event.currentTarget.focus()}
            onClick={() => onMute(page, !page.muted)}
          >
            {icons[state === 'playing' ? 'sound' : state]}
            <span className="sound-title">{page.title}</span>
            <span className="sound-tab">{page.name || 'New tab'}</span>
          </button>
        )
      })}
    </>
  )
}
