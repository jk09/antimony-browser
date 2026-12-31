import { Fragment } from 'react'
import type { RibbonFolder, RibbonItem } from '../shared/ribbon'

/** The commands of one folder, in a `MenuPopup`. */
export function FolderItems({
  folder,
  onPick,
}: {
  folder: RibbonFolder
  onPick: (item: RibbonItem) => void
}) {
  return (
    <>
      {folder.items.map((item) => (
        <Fragment key={item.path.join('/')}>
          {item.separated && <hr />}
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            aria-disabled={!item.enabled}
            onPointerMove={(event) => event.currentTarget.focus()}
            onClick={() => item.enabled && onPick(item)}
          >
            {item.label}
            {item.accelerator && <kbd>{item.accelerator}</kbd>}
          </button>
        </Fragment>
      ))}
    </>
  )
}
