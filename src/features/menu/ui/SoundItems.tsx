import { Fragment, useState } from 'react'
import type { PageSound } from '../../stacks/ipc'
import { icons } from './icons'

const playing = (page: PageSound) => page.audible && !page.muted

/** Every loaded page with its sound; a click mutes or unmutes it and leaves the list open. */
export function SoundItems({
  pages,
  onMute,
}: {
  pages: PageSound[]
  onMute: (page: PageSound, muted: boolean) => void
}) {
  // Which pages played when the list opened: a row that is clicked must not move away.
  const [first] = useState(() => new Set(pages.filter(playing).map((page) => page.stackId)))
  const above = pages.filter((page) => first.has(page.stackId))
  const below = pages.filter((page) => !first.has(page.stackId))
  return (
    <>
      {pages.length === 0 && <p className="sound-none">No page is loaded.</p>}
      {[...above, ...below].map((page, n) => {
        const state = page.muted ? 'muted' : page.audible ? 'playing' : 'silent'
        return (
          <Fragment key={page.stackId}>
            {n > 0 && n === above.length && <hr />}
            <button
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
          </Fragment>
        )
      })}
    </>
  )
}
