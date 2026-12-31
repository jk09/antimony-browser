import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import type { Stack } from '../ipc'
import { navigated, newStack, removeBranch, setTitle, trimToActive } from '../shared/tree'
import { StackArchive } from './archive'

const url = (name: string) => `https://site.example/${name}`
const open: StackArchive[] = []
/** The key drops the query, so tests can tell it from the address. */
const archiveAt = (file = join(mkdtempSync(join(tmpdir(), 'antimony-archive-')), 'a.sqlite')) => {
  const archive = new StackArchive(file, (value) => value.replace(/\?.*/, ''))
  open.push(archive)
  return Object.assign(archive, { file })
}
afterEach(() => open.splice(0).forEach((archive) => archive.close()))

/** A chain of pages, one per name, visited at 1, 2, 3… */
function chain(id: string, ...names: string[]): Stack {
  const stack = newStack(id, 100)
  stack.name = id
  names.forEach((name, n) => {
    navigated(stack, { url: url(name), entry: 'new', target: null }, n + 1)
    setTitle(stack, name.toUpperCase())
  })
  return stack
}
const titles = (archive: StackArchive, id: string) =>
  archive.pages(id).map((page) => `${page.title}${page.closed ? ' closed' : ''}`)

describe('StackArchive', () => {
  it('keeps every page ever open, also closed ones, and closed stacks', () => {
    const archive = archiveAt()
    const stack = chain('one', 'a', 'b', 'c')
    archive.sync([stack], 10)
    removeBranch(stack, 2)
    archive.sync([stack], 20)
    expect(titles(archive, 'one')).toEqual(['A', 'B closed', 'C closed'])
    expect(archive.list('')).toMatchObject([{ id: 'one', name: 'one', pages: 3, closedAt: null }])
    expect(archive.closedProps('one')).toBeNull()
    archive.closeStack(stack, 30)
    expect(archive.list('')).toMatchObject([{ id: 'one', closedAt: 30, title: 'A' }])
    expect(archive.closedProps('one')).toMatchObject({ id: 'one', rootId: 1, activeId: 1 })
  })

  it('keeps fields it does not know, for a restore', () => {
    const archive = archiveAt()
    archive.closeStack(
      { ...chain('one', 'a'), color: 'teal', ownIcon: 'cup', later: 'x' } as Stack,
      30,
    )
    expect(archive.closedProps('one')).toMatchObject({ color: 'teal', ownIcon: 'cup', later: 'x' })
    expect(archive.list('')).toMatchObject([{ color: 'teal', icon: 'cup' }])
  })

  it('does not keep empty stacks or ones that only showed the home page', () => {
    const archive = archiveAt()
    archive.closeStack(newStack('empty', 1), 5)
    archive.closeStack({ ...chain('home', 'home'), startRoot: true }, 5)
    archive.closeStack({ ...chain('used', 'home', 'a'), startRoot: true }, 5)
    expect(archive.list('').map((stack) => stack.id)).toEqual(['used'])
  })

  it('searches names and pages, and says which matched', () => {
    const archive = archiveAt()
    archive.sync([chain('lions', 'a', 'b'), chain('two', 'mane', 'c')], 10)
    expect(archive.list('LION')).toMatchObject([{ id: 'lions', named: true }])
    expect(archive.list('mane')).toMatchObject([{ id: 'two', named: false }])
    expect(archive.list('nothing')).toEqual([])
  })

  it('closes stacks and pages after a restart that are not open any more', () => {
    const first = archiveAt()
    const stack = chain('one', 'a', 'b')
    first.sync([stack, chain('gone', 'x')], 10)
    first.close()
    const archive = archiveAt(first.file)
    removeBranch(stack, 2)
    archive.closeMissing(new Set(['one']))
    archive.sync([stack], 20)
    expect(archive.list('').find((s) => s.id === 'gone')!.closedAt).toBe(100)
    expect(titles(archive, 'one')).toEqual(['A', 'B closed'])
  })

  it('forgets a page deleted from history: at once if closed, else when it closes', () => {
    const archive = archiveAt()
    const stack = chain('one', 'a', 'b?q=1', 'c')
    archive.closeStack(stack, 10)
    const other = chain('two', 'b?q=2', 'd')
    archive.sync([other], 10)
    archive.forgetPage(url('b'))
    expect(archive.pages('one').map((page) => [page.title, page.parentId])).toEqual([
      ['A', null],
      ['C', 1],
    ])
    expect(titles(archive, 'two')).toEqual(['B?Q=2', 'D'])
    archive.closeStack(other, 20)
    expect(archive.pages('two').map((page) => [page.title, page.parentId])).toEqual([['D', null]])
  })

  it('keeps an open page deleted from history when it is visited again', () => {
    const archive = archiveAt()
    const stack = chain('one', 'a')
    archive.sync([stack], 10)
    archive.forgetPage(url('a'))
    navigated(stack, { url: url('a'), entry: 'replaced', target: null }, 50)
    archive.closeStack(stack, 60)
    expect(titles(archive, 'one')).toEqual(['A'])
  })

  it('drops closed stacks and pages when history is cleared, open pages once they close', () => {
    const archive = archiveAt()
    const stack = chain('one', 'a', 'b', 'c')
    archive.closeStack(chain('closed', 'x'), 5)
    archive.sync([stack], 10)
    removeBranch(stack, 3)
    archive.sync([stack], 11)
    archive.clear()
    expect(archive.list('').map((s) => s.id)).toEqual(['one'])
    expect(titles(archive, 'one')).toEqual(['A', 'B'])
    trimToActive(stack)
    archive.sync([stack], 12)
    expect(titles(archive, 'one')).toEqual(['B'])
    archive.closeStack(stack, 13)
    expect(archive.list('')).toEqual([])
  })

  it('follows a page to the address history moved it to, until its own address changes', () => {
    const archive = archiveAt()
    const stack = chain('one', 'a')
    archive.sync([stack], 1)
    archive.rekey(url('a'), url('canonical'))
    setTitle(stack, 'New title')
    archive.sync([stack], 2)
    expect(archive.keyOfPage('one', 1)).toBe(url('canonical'))
    navigated(stack, { url: url('z'), entry: 'replaced', target: null }, 3)
    archive.sync([stack], 4)
    expect(archive.keyOfPage('one', 1)).toBe(url('z'))
    expect(archive.keyOfPage('one', 9)).toBeNull()
  })

  it('deletes only closed stacks', () => {
    const archive = archiveAt()
    const stack = chain('one', 'a')
    archive.sync([stack], 1)
    expect(archive.delete('one')).toBe(false)
    archive.closeStack(stack, 2)
    expect(archive.delete('one')).toBe(true)
    expect(archive.pages('one')).toEqual([])
  })

  it('keeps a written summary until the stack’s pages change, over a restart too', () => {
    const first = archiveAt()
    const stack = chain('one', 'a', 'b')
    first.sync([stack], 10)
    expect(first.list('')).toMatchObject([{ summary: 'A and B', summarized: false }])
    const { stacks, store } = first.summarySources(['one', 'gone'])
    expect(stacks).toEqual([
      {
        id: 'one',
        name: 'one',
        pages: [
          { title: 'A', url: url('a') },
          { title: 'B', url: url('b') },
        ],
      },
    ])
    store(
      new Map([
        ['one', 'Letters.'],
        ['gone', 'Nothing.'],
      ]),
    )
    first.close()
    const archive = archiveAt(first.file)
    expect(archive.list('')).toMatchObject([{ summary: 'Letters.', summarized: true }])
    navigated(stack, { url: url('c'), entry: 'new', target: null }, 20)
    archive.sync([stack], 20)
    expect(archive.list('')).toMatchObject([{ summary: 'Letters.', summarized: false }])
  })

  it('drops summaries with a deleted page, cleared history and their stack', () => {
    const archive = archiveAt()
    const all = [chain('one', 'a', 'b'), chain('two', 'c')]
    archive.sync(all, 10)
    const write = () =>
      archive.summarySources(['one', 'two']).store(
        new Map([
          ['one', 'First.'],
          ['two', 'Second.'],
        ]),
      )
    const summaries = () => archive.list('').map((stack) => stack.summary)
    write()
    archive.forgetPage(url('a'))
    expect(summaries().sort()).toEqual(['A and B', 'Second.'])
    // The deleted page is still open, but a model no longer reads of it.
    const asked = archive.summarySources(['one'])
    expect(asked.stacks[0]!.pages.map((page) => page.title)).toEqual(['B'])
    archive.forgetPage(url('b'))
    asked.store(new Map([['one', 'Written too late.']]))
    expect(summaries()).not.toContain('Written too late.')
    expect(archive.summarySources(['one']).stacks).toEqual([])
    archive.clear()
    expect(summaries()).not.toContain('Second.')
    write()
    archive.closeStack(all[1]!, 20)
    archive.delete('two')
    archive.close()
    const db = new DatabaseSync(archive.file)
    expect(db.prepare("SELECT * FROM summaries WHERE stack_id = 'two'").all()).toEqual([])
    db.close()
  })

  it('opens a database written before summaries, with its stacks', () => {
    const first = archiveAt()
    first.closeStack(chain('one', 'a'), 10)
    first.close()
    const db = new DatabaseSync(first.file)
    db.exec('DROP TABLE summaries; PRAGMA user_version = 1')
    db.close()
    expect(archiveAt(first.file).list('')).toMatchObject([{ id: 'one', summary: 'A' }])
  })

  it('finds a page where it is still open, else where it was visited last', () => {
    const archive = archiveAt()
    const visited = (id: string, at: number, name = 'a') => {
      const stack = newStack(id, at)
      navigated(stack, { url: url(name), entry: 'new', target: null }, at)
      return stack
    }
    expect(archive.findPage(url('a'))).toBeNull()
    archive.closeStack(visited('old', 10), 50)
    archive.closeStack(visited('late', 40), 50)
    archive.closeStack(visited('middle', 20), 60)
    expect(archive.findPage(url('a'))).toEqual({ stackId: 'late', pageId: 1 })
    const left = chain('left', 'x', 'a')
    archive.sync([left], 60)
    expect(archive.findPage(url('a'))).toEqual({ stackId: 'left', pageId: 2 })
    // Closed in the open stack, the page counts by its last visit like any other.
    removeBranch(left, 2)
    archive.sync([left], 70)
    expect(archive.findPage(url('a'))).toEqual({ stackId: 'late', pageId: 1 })
  })

  it('finds a page itself before its translation', () => {
    const archive = archiveAt()
    const strip = new StackArchive(archive.file, (value) => value.replace(/#.*/, ''))
    open.push(strip)
    strip.sync([chain('one', 'a', 'a#translated=Slovak')], 10)
    expect(strip.findPage(url('a'))).toEqual({ stackId: 'one', pageId: 1 })
    strip.sync([chain('two', 'b#translated=Slovak')], 10)
    expect(strip.findPage(url('b'))).toEqual({ stackId: 'two', pageId: 1 })
  })

  it('names each page once by its history key, last visited first', () => {
    const archive = archiveAt()
    archive.sync([chain('one', 'a?q=1', 'b', 'a?q=2')], 10)
    expect(archive.pageKeys('one')).toEqual([
      { id: 3, url: url('a?q=2'), key: url('a') },
      { id: 2, url: url('b'), key: url('b') },
    ])
  })

  it('refuses a database of a newer version', () => {
    const archive = archiveAt()
    archive.close()
    const db = new DatabaseSync(archive.file)
    db.exec('PRAGMA user_version = 99')
    db.close()
    expect(() => archiveAt(archive.file)).toThrow('newer Antimony')
  })
})
