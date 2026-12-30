// Folders of stacks: a tree by `parentId`. Pure: no electron, Node or React imports.
import type { StackFolder } from '../ipc'

export const MAX_FOLDER_NAME = 60
export const MAX_FOLDERS = 200
export const NEW_FOLDER = 'New folder'

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A name as it is kept: one line, no `/` (which separates folders in a path); '' if nothing is left. */
export const cleanFolderName = (typed: string): string =>
  typed
    // eslint-disable-next-line no-control-regex
    .replace(/[/\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_FOLDER_NAME)
    .trim()

/** Names are the same whatever their case, as in the Windows file system. */
export const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** The folders directly in a folder (null: at the top level), by name. */
export const foldersIn = (folders: readonly StackFolder[], parentId: string | null) =>
  folders
    .filter((folder) => folder.parentId === parentId)
    .sort((a, b) => collator.compare(a.name, b.name))

/** `name`, or `name (2)`, `name (3)`… when another folder in `parentId` has it. */
export function freeFolderName(
  folders: readonly StackFolder[],
  name: string,
  parentId: string | null,
  except?: string,
): string {
  const taken = folders.filter((f) => f.parentId === parentId && f.id !== except)
  const isFree = (candidate: string) => !taken.some((f) => sameName(f.name, candidate))
  if (isFree(name)) return name
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`
    const candidate = name.slice(0, MAX_FOLDER_NAME - suffix.length).trimEnd() + suffix
    if (isFree(candidate)) return candidate
  }
}

/** The folder and the ones it is in, outermost first; empty for the top level or an unknown id. */
export function folderPath(
  folders: readonly StackFolder[],
  id: string | null | undefined,
): StackFolder[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const path: StackFolder[] = []
  for (let at = byId.get(id ?? ''); at; at = byId.get(at.parentId ?? '')) path.unshift(at)
  return path
}

/** `Climbing/Howse Peak`: how the assistant names a folder. '' at the top level. */
export const pathName = (folders: readonly StackFolder[], id: string | null | undefined): string =>
  folderPath(folders, id)
    .map((folder) => folder.name)
    .join('/')

/** Whether `id` is `ancestor` or anywhere inside it. */
export const isInside = (
  folders: readonly StackFolder[],
  id: string | null | undefined,
  ancestor: string,
): boolean => folderPath(folders, id).some((folder) => folder.id === ancestor)

/** The names of a path as typed or given by the assistant. */
export const splitPath = (path: string): string[] =>
  path.split('/').map(cleanFolderName).filter(Boolean)

/** The folder a path names, or null. */
export function folderAt(folders: readonly StackFolder[], names: string[]): StackFolder | null {
  let found: StackFolder | undefined
  for (const name of names) {
    const parentId: string | null = found?.id ?? null
    found = folders.find((f) => f.parentId === parentId && sameName(f.name, name))
    if (!found) return null
  }
  return found ?? null
}

/**
 * The folders of `stacks.json`. What is damaged is left out or put at the top level: it isn't worth
 * losing the stacks for.
 */
export function parseFolders(raw: unknown): StackFolder[] {
  if (!Array.isArray(raw)) return []
  const folders: StackFolder[] = []
  for (const entry of raw.slice(0, MAX_FOLDERS)) {
    if (!isRecord(entry)) continue
    const { id, name, parentId } = entry
    if (typeof id !== 'string' || !id || folders.some((folder) => folder.id === id)) continue
    folders.push({
      id,
      name: (typeof name === 'string' && cleanFolderName(name)) || NEW_FOLDER,
      parentId: typeof parentId === 'string' ? parentId : null,
    })
  }
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  for (const folder of folders) {
    // Up from every folder there is a top; one that leads back to itself is cut loose.
    const seen = new Set([folder.id])
    for (let at = folder; at.parentId !== null; at = byId.get(at.parentId)!) {
      if (!byId.has(at.parentId) || seen.has(at.parentId)) {
        at.parentId = null
        break
      }
      seen.add(at.parentId)
    }
  }
  return folders
}
