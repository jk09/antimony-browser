// The folders in the overview of all stacks: a folder's card, and the path to the folder shown.
import type { DragEvent, ReactNode } from 'react'
import type { StackFolder, StackSummary } from '../ipc'
import { folderPath, foldersIn, isInside } from '../shared/folders'
import { windowsThatFit } from '../shared/tiles'
import { counted, Highlight, WindowIcon } from './parts'

/** Stacks whose pictures a folder shows. */
const MAX_PICTURES = 4

export function FolderIcon({ plus = false }: { plus?: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M1.75 12.75v-9.5h4.5L8 5h6.25v7.75z" />
      {plus && <path d="M8 7v4M6 9h4" />}
    </svg>
  )
}

/** What a folder holds, and whether its stacks can be shown side by side in windows. */
export function insideOf(folder: StackFolder, folders: StackFolder[], stacks: StackSummary[]) {
  const direct = stacks.filter((stack) => stack.folderId === folder.id)
  const inner = foldersIn(folders, folder.id)
  const showable = inner.length > 0 ? 0 : direct.filter((stack) => stack.pages > 0).length
  const { availWidth: width, availHeight: height } = window.screen
  return {
    stacks: direct.length,
    folders: inner.length,
    /** Windows it opens; 0: it has folders inside, or no pages. */
    windows: Math.min(showable, windowsThatFit({ width, height })),
    showable,
  }
}

/** `Open 3 stacks side by side`, or, when not all fit on the screen, `Open 12 of 14 stacks…`. */
export const openLabel = ({ windows, showable }: { windows: number; showable: number }) =>
  `Open ${windows < showable ? `${windows} of ` : ''}${counted(showable, 'stack')} side by side`

/** The inside of a folder's card; the overview draws the card itself, like a stack's. */
export function FolderCard({
  folder,
  folders,
  stacks,
  query,
  title,
  picture,
  onOpen,
  onWindows,
  onRename,
  onRemove,
}: {
  folder: StackFolder
  folders: StackFolder[]
  stacks: StackSummary[]
  query: string
  /** In place of the name while it is edited. */
  title: ReactNode
  picture: (stack: StackSummary) => ReactNode
  onOpen: () => void
  onWindows: () => void
  onRename: () => void
  onRemove: () => void
}) {
  const inside = insideOf(folder, folders, stacks)
  const pictured = stacks.filter((stack) => isInside(folders, stack.folderId, folder.id))
  const above = folderPath(folders, folder.parentId)
  return (
    <>
      <div className="overview-head">
        <span className="overview-folder-icon">
          <FolderIcon />
        </span>
        {title || (
          <button
            type="button"
            className="overview-title"
            onClick={(event) => (event.shiftKey ? onWindows() : onOpen())}
          >
            <span className="overview-name">
              <Highlight text={folder.name} query={query} />
            </span>
            <span className="overview-detail">
              {query && above.length > 0 && `${above.map((f) => f.name).join(' › ')} · `}
              {[
                inside.folders > 0 && counted(inside.folders, 'folder'),
                (inside.stacks > 0 || inside.folders === 0) && counted(inside.stacks, 'stack'),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </button>
        )}
        {!title && (
          <>
            <button
              type="button"
              className="stack-action overview-more"
              aria-label={`Rename folder ${folder.name}`}
              title="Rename (F2)"
              onClick={onRename}
            >
              ✎
            </button>
            {inside.windows > 0 && (
              <button
                type="button"
                className="stack-action"
                aria-label={`${openLabel(inside)}: ${folder.name}`}
                title={`${openLabel(inside)}, each in a window (Shift+Enter)`}
                onClick={onWindows}
              >
                <WindowIcon />
              </button>
            )}
            <button
              type="button"
              className="stack-action overview-more"
              aria-label={`Remove folder ${folder.name}`}
              title="Remove the folder; its stacks stay open"
              onClick={onRemove}
            >
              ×
            </button>
          </>
        )}
      </div>
      <div className="overview-folder" aria-hidden="true">
        {pictured.slice(0, MAX_PICTURES).map(picture)}
        {pictured.length === 0 && <span className="overview-detail">Empty</span>}
      </div>
    </>
  )
}

/** Where the folder shown is; a click goes there, and cards can be dropped on it. */
export function FolderPath({
  folders,
  here,
  target,
  onGo,
  onDragOver,
  onDrop,
}: {
  folders: StackFolder[]
  here: string | null
  /** Where the dragged cards would go; undefined: nowhere here. */
  target: string | null | undefined
  onGo: (folderId: string | null) => void
  onDragOver: (event: DragEvent, folderId: string | null) => void
  onDrop: (event: DragEvent) => void
}) {
  const steps: { id: string | null; name: string }[] = [
    { id: null, name: 'All stacks' },
    ...folderPath(folders, here),
  ]
  return (
    <nav className="overview-path" aria-label="Folder">
      <ol>
        {steps.map(({ id, name }) => (
          <li key={id ?? ''}>
            <button
              type="button"
              className={target === id ? 'drop-into' : undefined}
              aria-current={id === here ? 'location' : undefined}
              onClick={() => onGo(id)}
              onDragOver={(event) => onDragOver(event, id)}
              onDrop={onDrop}
            >
              {name}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  )
}
