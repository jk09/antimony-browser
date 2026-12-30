import { describe, expect, it } from 'vitest'
import type { StackFolder } from '../ipc'
import {
  cleanFolderName,
  folderAt,
  foldersIn,
  freeFolderName,
  isInside,
  parseFolders,
  pathName,
  splitPath,
} from './folders'

const folder = (id: string, name: string, parentId: string | null = null): StackFolder => ({
  id,
  name,
  parentId,
})
const folders = [
  folder('p', 'Peak 10', 'c'),
  folder('c', 'Climbing'),
  folder('q', 'peak 9', 'c'),
  folder('b', 'Bread'),
]

describe('folders', () => {
  it('lists the folders of a folder by name, numbers in order', () => {
    expect(foldersIn(folders, null).map((f) => f.name)).toEqual(['Bread', 'Climbing'])
    expect(foldersIn(folders, 'c').map((f) => f.name)).toEqual(['peak 9', 'Peak 10'])
  })

  it('keeps a name as typed, on one line, without slashes and not too long', () => {
    expect(cleanFolderName('  Howse   Peak ')).toBe('Howse Peak')
    expect(cleanFolderName('a/b\nc')).toBe('a b c')
    expect(cleanFolderName(' / ')).toBe('')
    expect(cleanFolderName('x'.repeat(100))).toHaveLength(60)
  })

  it('numbers a name another folder beside it has, whatever the case', () => {
    expect(freeFolderName(folders, 'climbing', null)).toBe('climbing (2)')
    expect(freeFolderName(folders, 'Climbing', 'c')).toBe('Climbing')
    expect(freeFolderName(folders, 'CLIMBING', null, 'c')).toBe('CLIMBING')
    const long = 'x'.repeat(60)
    expect(freeFolderName([folder('l', long)], long, null)).toBe(`${'x'.repeat(56)} (2)`)
  })

  it('finds folders by path and names them', () => {
    expect(pathName(folders, 'p')).toBe('Climbing/Peak 10')
    expect(pathName(folders, null)).toBe('')
    expect(folderAt(folders, splitPath('/climbing / PEAK 10/'))?.id).toBe('p')
    expect(folderAt(folders, splitPath('climbing/nope'))).toBeNull()
    expect(isInside(folders, 'p', 'c')).toBe(true)
    expect(isInside(folders, 'c', 'c')).toBe(true)
    expect(isInside(folders, 'c', 'p')).toBe(false)
  })

  it('repairs damaged folders instead of failing', () => {
    expect(parseFolders(undefined)).toEqual([])
    expect(
      parseFolders([
        null,
        folder('a', 'A', 'b'),
        folder('b', 'B', 'a'),
        folder('b', 'twice'),
        folder('c', '', 'gone'),
        { id: 5, name: 'x' },
        folder('d', 'D', 'b'),
      ]),
    ).toEqual([
      folder('a', 'A', 'b'),
      folder('b', 'B'),
      folder('c', 'New folder'),
      folder('d', 'D', 'b'),
    ])
  })
})
