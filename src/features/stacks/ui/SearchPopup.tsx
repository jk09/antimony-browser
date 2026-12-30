import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react'
import type { StackRow } from '../ipc'
import { searchPages, urlPrefixLength } from '../shared/search'
import { Highlight } from './parts'
import { useDismiss } from './useDismiss'

/** The pages of the stack the search found; `selected` is what Enter opens. */
function Results({
  id,
  rows,
  hits,
  selected,
  query,
  activeId,
  onPick,
  onSelect,
}: {
  id: string
  rows: StackRow[]
  hits: number[]
  selected: number
  query: string
  activeId: number | null
  onPick: (row: StackRow) => void
  onSelect: (index: number) => void
}) {
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [selected])
  const count = `${hits.length} matching ${hits.length === 1 ? 'page' : 'pages'}`
  return (
    <div className="stack-results-wrap">
      <span className="visually-hidden" role="status">
        {count}
      </span>
      {hits.length === 0 ? (
        <p className="stack-results-empty">No matching pages</p>
      ) : (
        <ul ref={list} id={id} role="listbox" aria-label="Matching pages" className="stack-results">
          {hits.map((index, n) => {
            const row = rows[index]!
            return (
              <li
                key={row.id}
                id={`${id}-${row.id}`}
                role="option"
                aria-selected={n === selected}
                aria-current={row.id === activeId ? 'page' : undefined}
                className={`stack-result${n === selected ? ' selected' : ''}`}
                title={row.url}
                // Keep focus in the search box.
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => n !== selected && onSelect(n)}
                onClick={() => onPick(row)}
              >
                <span className="stack-row-title">
                  <Highlight text={row.title || row.url} query={query} />
                </span>
                {row.title && (
                  <span className="stack-row-url">
                    {row.url.slice(0, urlPrefixLength(row.url))}
                    <Highlight text={row.url.slice(urlPrefixLength(row.url))} query={query} />
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/**
 * The search box over the current stack's pages, with what it finds. It pops up from the magnifying
 * glass in the panel; choosing a page, Escape or anything elsewhere closes it.
 */
export function SearchPopup({
  text,
  asked,
  left,
  rows,
  activeId,
  onPick,
  onClose,
  onDismiss,
}: {
  /** What to start with: the character typed in the tree. */
  text: string
  /** Counts the times the search was asked for: the box takes the keyboard each time. */
  asked: number
  /** Where the magnifying glass is in the panel: under the breadcrumbs the popup starts there. */
  left: number
  rows: StackRow[]
  activeId: number | null
  onPick: (row: StackRow) => void
  /** Escape. */
  onClose: () => void
  /** Something elsewhere was used, which has the keyboard now. */
  onDismiss: () => void
}) {
  const resultsId = useId()
  const popup = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState(text)
  const [selected, setSelected] = useState(0)
  const hits = useMemo(() => searchPages(rows, query), [rows, query])
  const searching = query.trim() !== ''
  const selectedHit = Math.min(selected, hits.length - 1)
  useDismiss(popup, true, onDismiss, '.stack-search-button')

  useEffect(() => {
    const box = input.current!
    box.focus()
    // Asked for again: ready for another search. A character typed in the tree is only its start.
    if (asked > 1) box.select()
    else box.setSelectionRange(box.value.length, box.value.length)
  }, [asked])

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step !== undefined) {
      event.preventDefault()
      if (hits.length > 0) setSelected((selectedHit + step + hits.length) % hits.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const hit = hits[selectedHit]
      if (searching && hit !== undefined) onPick(rows[hit]!)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
  }

  return (
    <div
      ref={popup}
      className="stack-search-popup"
      style={{ '--left': `${left}px` } as CSSProperties}
      role="dialog"
      aria-label="Search page history"
    >
      <input
        ref={input}
        className="stack-search"
        type="text"
        role="combobox"
        aria-label="Search page history in this stack"
        aria-autocomplete="list"
        aria-expanded={searching && hits.length > 0}
        aria-controls={searching && hits.length > 0 ? resultsId : undefined}
        aria-activedescendant={
          searching && hits[selectedHit] !== undefined
            ? `${resultsId}-${rows[hits[selectedHit]]!.id}`
            : undefined
        }
        placeholder="Search page history"
        title="Search this stack's pages by title or URL"
        spellCheck={false}
        autoComplete="off"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value)
          setSelected(0)
        }}
        onKeyDown={onKeyDown}
      />
      {searching && (
        <Results
          id={resultsId}
          rows={rows}
          hits={hits}
          selected={selectedHit}
          query={query}
          activeId={activeId}
          onPick={onPick}
          onSelect={setSelected}
        />
      )}
    </div>
  )
}
