import { randomUUID } from 'node:crypto'
import type { StackFolder } from '../ipc'
import {
  cleanFolderName,
  freeFolderName,
  isInside,
  MAX_FOLDERS,
  NEW_FOLDER,
} from '../shared/folders'

/** The folders of stacks, and the rules for changing them. Stacks name theirs in `folderId`. */
export class StackFolders {
  constructor(private folders: StackFolder[]) {}

  list = (): StackFolder[] => this.folders.map((folder) => ({ ...folder }))

  get(id: unknown): StackFolder | undefined {
    return this.folders.find((folder) => folder.id === id)
  }

  hasFolders = (id: string) => this.folders.some((folder) => folder.parentId === id)

  create(name: string, parentId: string | null): StackFolder {
    if (this.folders.length >= MAX_FOLDERS) {
      throw new TypeError(`There can be at most ${MAX_FOLDERS} folders.`)
    }
    const free = freeFolderName(this.folders, cleanFolderName(name) || NEW_FOLDER, parentId)
    const folder = { id: randomUUID(), name: free, parentId }
    this.folders.push(folder)
    return folder
  }

  /** The folder a path of names leads to; the missing ones are made. */
  ensure(names: string[]): StackFolder {
    let folder: StackFolder | undefined
    for (const name of names) {
      const parentId: string | null = folder?.id ?? null
      folder =
        this.folders.find(
          (f) => f.parentId === parentId && f.name.toLowerCase() === name.toLowerCase(),
        ) ?? this.create(name, parentId)
    }
    if (!folder) throw new TypeError('A folder needs a name.')
    return folder
  }

  /** Changes nothing when no name is left of what was typed. */
  rename(folder: StackFolder, name: string): void {
    const wanted = cleanFolderName(name)
    if (wanted) folder.name = freeFolderName(this.folders, wanted, folder.parentId, folder.id)
  }

  canMove = (folder: StackFolder, parentId: string | null) =>
    !isInside(this.folders, parentId, folder.id)

  /** Into another folder, or to the top level; its name may get a number there. */
  move(folder: StackFolder, parentId: string | null): void {
    if (!this.canMove(folder, parentId)) {
      throw new TypeError('A folder can’t be put into itself or a folder inside it.')
    }
    if (folder.parentId === parentId) return
    folder.name = freeFolderName(this.folders, folder.name, parentId, folder.id)
    folder.parentId = parentId
  }

  /** Drops every folder that isn't `wanted`; a folder of a wanted one must be wanted too. */
  keepOnly(wanted: (id: string) => boolean): void {
    const kept = this.folders.filter((folder) => wanted(folder.id))
    this.folders = kept
  }

  /** The folders in it move up to where it was; its stacks are for the caller to move. */
  remove(folder: StackFolder): void {
    this.folders = this.folders.filter((other) => other !== folder)
    for (const child of this.folders.filter((other) => other.parentId === folder.id)) {
      this.move(child, folder.parentId)
    }
  }
}
