import { useMemo, useState } from 'react'
import { isWebAddress, type DraggedPage } from '../../../shared/page-drag'
import type { StackPages } from '../../stacks/ipc'
import { pageName } from './attachments'
import { check, fileIcon, pageIcon } from './icons'

/** Most pages listed at once; the search field finds the others. */
const MAX_LISTED = 100

/** The open pages by tab that have every word of `search`, each address once and none of `leftOut`. */
function findPages(pages: StackPages[], search: string, leftOut: string[]) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const seen = new Set(leftOut)
  const tabs: { id: string; name: string; rows: StackPages['rows'] }[] = []
  let listed = 0
  let more = 0
  let any = false
  for (const { id, name, rows } of pages) {
    const found: StackPages['rows'] = []
    for (const row of rows) {
      if (!isWebAddress(row.url) || seen.has(row.url)) continue
      any = true
      const text = `${name} ${row.title} ${row.url}`.toLowerCase()
      if (!words.every((word) => text.includes(word))) continue
      seen.add(row.url)
      if (listed < MAX_LISTED) {
        found.push(row)
        listed++
      } else more++
    }
    if (found.length > 0) tabs.push({ id, name, rows: found })
  }
  /** `any`: whether there is anything to search. */
  return { tabs, more, any }
}

/** What + adds to the request: the page on screen, files, and other open pages. */
export function ContextMenu({
  current,
  currentAdded,
  pages,
  added,
  onCurrent,
  onFiles,
  onPage,
}: {
  /** The page on screen; null without one. */
  current: DraggedPage | null
  currentAdded: boolean
  /** The open tabs with their pages; null while they load. */
  pages: StackPages[] | null
  /** Addresses of the pages that are in the context already. */
  added: string[]
  onCurrent: () => void
  onFiles: () => void
  onPage: (page: DraggedPage) => void
}) {
  const [search, setSearch] = useState('')
  const { tabs, more, any } = useMemo(
    () => findPages(pages ?? [], search, [...added, ...(current ? [current.url] : [])]),
    [pages, search, added, current],
  )

  return (
    <>
      <button
        type="button"
        className="prompt-popup-item"
        aria-pressed={currentAdded}
        aria-label="This page"
        title="The assistant can read the page you have open and, with your approval, act on it"
        onClick={onCurrent}
      >
        <span className="prompt-popup-mark">{currentAdded ? check : pageIcon}</span>
        <span className="prompt-popup-name">This page</span>
        <span className="prompt-popup-detail">{current ? pageName(current) : ''}</span>
      </button>
      <button type="button" className="prompt-popup-item" aria-label="Files" onClick={onFiles}>
        <span className="prompt-popup-mark">{fileIcon}</span>
        <span className="prompt-popup-name">Files…</span>
        <span className="prompt-popup-detail">Images, PDFs, text</span>
      </button>
      {any && (
        <>
          <hr />
          <input
            type="search"
            className="prompt-popup-search"
            aria-label="Find an open page"
            placeholder="Other open pages"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              const first = tabs[0]?.rows[0]
              if (event.key === 'Enter' && search.trim() && first) onPage(first)
            }}
          />
          {tabs.map((tab) => (
            <div key={tab.id} role="group" aria-label={tab.name}>
              <div className="prompt-popup-heading">{tab.name}</div>
              {tab.rows.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  className="prompt-popup-item"
                  title={row.url}
                  onClick={() => onPage(row)}
                >
                  <span className="prompt-popup-mark">{pageIcon}</span>
                  <span className="prompt-popup-name">{pageName(row)}</span>
                </button>
              ))}
            </div>
          ))}
          {tabs.length === 0 && <p className="prompt-popup-note">No open page matches.</p>}
          {more > 0 && <p className="prompt-popup-note">{more} more: type to narrow</p>}
        </>
      )}
    </>
  )
}
