import { describe, expect, it } from 'vitest'
import type { Stack } from '../ipc'
import {
  backTarget,
  deriveName,
  forwardTarget,
  navigated,
  newStack,
  outline,
  prune,
  branchOf,
  canPutBack,
  canRejoin,
  closeUnpinned,
  cutAround,
  putBack,
  rejoin,
  removeNodes,
  removeBranch,
  restoreBranch,
  rows,
  setTitle,
  pageRefs,
  slug,
  trimToActive,
  uniqueName,
} from './tree'
import { parseStack } from './stored'

const A = 'https://a.example/'
const B = 'https://a.example/b'
const C = 'https://a.example/c'
const C2 = 'https://a.example/c2'

let clock = 0
const go = (stack: Stack, url: string, entry: 'new' | 'replaced' | 'back' | 'forward' = 'new') =>
  navigated(stack, { url, entry, target: null }, ++clock)
const goTo = (stack: Stack, target: number, url: string) =>
  navigated(stack, { url, entry: 'new', target }, ++clock)
const shape = (stack: Stack) => rows(stack).map((row) => `${'.'.repeat(row.depth)}${row.url}`)
const idOf = (stack: Stack, url: string) => rows(stack).find((row) => row.url === url)!.id

describe('stack tree', () => {
  it('removes a branch; the parent becomes active when the active node goes', () => {
    const stack = newStack('s', 0)
    go(stack, A)
    go(stack, B)
    go(stack, C)
    goTo(stack, idOf(stack, B), B)
    go(stack, C2)
    // A → B → (C, C2), C2 active
    expect(removeBranch(stack, idOf(stack, C))).toBe(false)
    expect(shape(stack)).toEqual([A, `.${B}`, `..${C2}`])
    expect(removeBranch(stack, idOf(stack, B))).toBe(true)
    expect(shape(stack)).toEqual([A])
    expect(stack.activeId).toBe(stack.rootId)
    expect(Object.keys(stack.nodes)).toHaveLength(1)
    expect(() => removeBranch(stack, stack.rootId!)).toThrow(RangeError)
  })

  it('puts a removed branch back where it was', () => {
    const stack = newStack('s', 0)
    for (const url of [A, B, C]) go(stack, url)
    goTo(stack, idOf(stack, A), A)
    go(stack, C2)
    const before = shape(stack)
    const branch = branchOf(stack, idOf(stack, B))
    expect(branch.map((node) => node.url)).toEqual([B, C])
    removeBranch(stack, branch[0]!.id)
    expect(shape(stack)).toEqual([A, `.${C2}`])
    restoreBranch(stack, branch)
    expect(shape(stack)).toEqual(before)
    expect(() => restoreBranch(newStack('t', 0), branch)).toThrow(RangeError)
  })

  describe('closing the pages that aren’t pinned', () => {
    const D = 'https://a.example/d'
    /** A → B → (C → D, C2), D active, with `pinned` pinned. */
    const build = (...pinned: string[]) => {
      const stack = newStack('s', 0)
      for (const url of [A, B, C2]) go(stack, url)
      goTo(stack, idOf(stack, B), B)
      for (const url of [C, D]) go(stack, url)
      for (const url of pinned) stack.nodes[idOf(stack, url)]!.pinned = true
      return stack
    }
    const activeUrl = (stack: Stack) => stack.nodes[stack.activeId!]!.url

    it('leaves exactly the pinned pages, each under the nearest one it came from', () => {
      const stack = build(A, C, D)
      const { activeId } = stack
      expect(closeUnpinned(stack)!.nodes.map((node) => node.url)).toEqual([B, C2])
      expect(shape(stack)).toEqual([A, `.${C}`, `..${D}`])
      expect(stack.activeId).toBe(activeId)
      expect(() => parseStack(stack)).not.toThrow()
    })

    it('puts pages without a pinned one before them under the oldest, and puts all back', () => {
      const stack = build(C2, D)
      stack.startRoot = true
      const before = structuredClone(stack)
      const closed = closeUnpinned(stack)!
      expect(shape(stack)).toEqual([C2, `.${D}`])
      expect(stack.startRoot).toBeUndefined()
      expect(() => parseStack(stack)).not.toThrow()
      const { activeId } = stack
      putBack(stack, closed)
      expect({ ...stack, activeId: before.activeId }).toEqual(before)
      expect(stack.activeId).toBe(activeId)
    })

    it('shows the nearest pinned page before the one shown, else the first page left', () => {
      const near = build(A, B)
      expect(closeUnpinned(near)!.activeId).toBe(idOf(near, B))
      expect(activeUrl(near)).toBe(B)
      const other = build(C2)
      closeUnpinned(other)
      expect(activeUrl(other)).toBe(C2)
    })

    it('closes nothing without a pinned page or without others', () => {
      for (const stack of [build(), build(A, B, C, C2, D)]) {
        const before = structuredClone(stack)
        expect(closeUnpinned(stack)).toBeNull()
        expect(stack).toEqual(before)
      }
    })

    it('puts them back with the pages opened since, but not once a pinned page is gone', () => {
      const stack = build(A, D)
      const closed = closeUnpinned(stack)!
      go(stack, 'https://a.example/e')
      const gone = structuredClone(stack)
      putBack(stack, closed)
      expect(shape(stack)).toEqual([
        A,
        `.${B}`,
        `..${C2}`,
        `..${C}`,
        `...${D}`,
        '....https://a.example/e',
      ])
      removeBranch(gone, idOf(gone, D))
      expect(canPutBack(gone, closed)).toBe(false)
      expect(() => putBack(gone, closed)).toThrow(RangeError)
    })

    it('can take every page out, and says whether the page shown changed', () => {
      const stack = build()
      expect(removeNodes(stack, new Set([idOf(stack, B)]))).toBe(false)
      expect(removeNodes(stack, new Set(rows(stack).map(({ id }) => id)))).toBe(true)
      expect(stack).toMatchObject({ nodes: {}, rootId: null, activeId: null })
    })

    it('drops pinned pages last when a stack is full', () => {
      const stack = build(C2)
      const E = 'https://a.example/e'
      goTo(stack, idOf(stack, B), B)
      go(stack, E)
      goTo(stack, idOf(stack, D), D)
      // C2 was visited before E, but is pinned.
      prune(stack, 5)
      expect(shape(stack)).toEqual([A, `.${B}`, `..${C2}`, `..${C}`, `...${D}`])
      prune(stack, 4)
      expect(shape(stack)).toEqual([A, `.${B}`, `..${C}`, `...${D}`])
    })
  })

  describe('closing a page above the active one', () => {
    /** A → B → (C, C2), C active with D under it. */
    const D = 'https://a.example/d'
    const build = () => {
      const stack = newStack('s', 0)
      for (const url of [A, B, C, D]) go(stack, url)
      goTo(stack, idOf(stack, B), B)
      go(stack, C2)
      goTo(stack, idOf(stack, C), C)
      return stack
    }

    it('keeps the active page with its own branch in the place of the closed one', () => {
      const stack = build()
      const cut = cutAround(stack, idOf(stack, B))
      expect(cut.nodes.map((node) => node.url).sort()).toEqual([B, C2])
      expect(shape(stack)).toEqual([A, `.${C}`, `..${D}`])
      expect(stack.nodes[stack.activeId!]!.url).toBe(C)
      expect(() => parseStack(stack)).not.toThrow()
    })

    it('makes it the root when the root is closed, and puts all of it back', () => {
      const stack = build()
      stack.startRoot = true
      const before = structuredClone(stack)
      const cut = cutAround(stack, stack.rootId!)
      expect(shape(stack)).toEqual([C, `.${D}`])
      expect(stack.startRoot).toBeUndefined()
      expect(() => parseStack(stack)).not.toThrow()
      rejoin(stack, cut)
      expect(stack).toEqual(before)
    })

    it('puts it back with the pages opened since, and not once the kept page moved', () => {
      const stack = build()
      const cut = cutAround(stack, idOf(stack, B))
      go(stack, 'https://a.example/e')
      rejoin(stack, cut)
      expect(shape(stack)).toEqual([
        A,
        `.${B}`,
        `..${C}`,
        `...${D}`,
        '...https://a.example/e',
        `..${C2}`,
      ])
      const again = cutAround(stack, idOf(stack, B))
      cutAround(stack, idOf(stack, A))
      expect(canRejoin(stack, again)).toBe(false)
      expect(() => rejoin(stack, again)).toThrow(RangeError)
    })

    it('refuses the active page and pages that are not above it', () => {
      const stack = build()
      expect(() => cutAround(stack, stack.activeId!)).toThrow(RangeError)
      expect(() => cutAround(stack, idOf(stack, C2))).toThrow(RangeError)
    })
  })

  it('builds A → B → C from links, C active', () => {
    const stack = newStack('s', 0)
    go(stack, A)
    go(stack, B)
    go(stack, C)
    expect(shape(stack)).toEqual([A, `.${B}`, `..${C}`])
    expect(stack.activeId).toBe(idOf(stack, C))
  })

  it('going to a node keeps every node in place and only moves the active one', () => {
    const stack = newStack('s', 0)
    for (const url of [A, B, C]) go(stack, url)
    goTo(stack, idOf(stack, A), A)
    expect(shape(stack)).toEqual([A, `.${B}`, `..${C}`])
    expect(stack.activeId).toBe(idOf(stack, A))
    goTo(stack, idOf(stack, B), B)
    expect(stack.activeId).toBe(idOf(stack, B))
  })

  it('branches when going back to B and following another link', () => {
    const stack = newStack('s', 0)
    for (const url of [A, B, C]) go(stack, url)
    goTo(stack, idOf(stack, B), B)
    go(stack, C2)
    expect(shape(stack)).toEqual([A, `.${B}`, `..${C}`, `..${C2}`])
    expect(stack.activeId).toBe(idOf(stack, C2))
    expect(rows(stack).map((row) => row.last)).toEqual([true, true, false, true])
  })

  it('reuses a child with the same page, and stays on the same page for fragments and reloads', () => {
    const stack = newStack('s', 0)
    for (const url of [A, B]) go(stack, url)
    goTo(stack, idOf(stack, A), A)
    go(stack, `${B}#top`)
    expect(shape(stack)).toEqual([A, `.${B}#top`])
    go(stack, `${B}#other`)
    go(stack, `${B}#other`, 'replaced')
    expect(shape(stack)).toEqual([A, `.${B}#other`])
  })

  it('goes to a page already in the stack instead of adding it again', () => {
    const stack = newStack('s', 0)
    for (const url of [A, B, C]) go(stack, url)
    // Two pages linking to each other: no node per click.
    for (const url of [B, C, B, C]) go(stack, url)
    expect(shape(stack)).toEqual([A, `.${B}`, `..${C}`])
    expect(stack.activeId).toBe(idOf(stack, C))
    // A sibling is found too.
    goTo(stack, idOf(stack, B), B)
    go(stack, C2)
    go(stack, C)
    expect(shape(stack)).toEqual([A, `.${B}`, `..${C}`, `..${C2}`])
    expect(stack.activeId).toBe(idOf(stack, C))
  })

  it('goes to the nearest of several nodes with the page', () => {
    const stack = newStack('s', 0)
    const branch = (url: string) =>
      navigated(stack, { url, entry: 'new', target: null, branch: true }, ++clock)
    // A stack with duplicates: A → B → A → B → C
    for (const url of [A, B, A, B, C]) branch(url)
    expect(shape(stack)).toEqual([A, `.${B}`, `..${A}`, `...${B}`, `....${C}`])
    const ids = rows(stack).map((row) => row.id)
    go(stack, B)
    expect(stack.activeId).toBe(ids[3])
    go(stack, A)
    expect(stack.activeId).toBe(ids[2])
    go(stack, B)
    expect(stack.activeId).toBe(ids[3])
  })

  it('handles back and forward started by the page itself', () => {
    const stack = newStack('s', 0)
    for (const url of [A, B, C]) go(stack, url)
    go(stack, A, 'back')
    expect(stack.activeId).toBe(idOf(stack, A))
    go(stack, B, 'forward')
    expect(stack.activeId).toBe(idOf(stack, B))
    expect(shape(stack)).toEqual([A, `.${B}`, `..${C}`])
  })

  it('replaceState and redirects update the active node', () => {
    const stack = newStack('s', 0)
    go(stack, A)
    go(stack, `${A}?page=2`, 'replaced')
    expect(shape(stack)).toEqual([`${A}?page=2`])
  })

  it('back goes to the parent, forward to the most recently visited child', () => {
    const stack = newStack('s', 0)
    for (const url of [A, B, C]) go(stack, url)
    goTo(stack, idOf(stack, B), B)
    go(stack, C2)
    goTo(stack, idOf(stack, B), B)
    expect(backTarget(stack)).toBe(idOf(stack, A))
    expect(forwardTarget(stack)).toBe(idOf(stack, C2))
    goTo(stack, idOf(stack, C), C)
    goTo(stack, idOf(stack, B), B)
    expect(forwardTarget(stack)).toBe(idOf(stack, C))
    goTo(stack, idOf(stack, A), A)
    expect(backTarget(stack)).toBeNull()
    goTo(stack, idOf(stack, C), C)
    expect(forwardTarget(stack)).toBeNull()
  })

  it('names stacks once from the root title, or its host', () => {
    expect(slug('Hacker News — Search!')).toBe('hacker-news-search')
    expect(slug('Ünïcode')).toBe('unicode')
    expect(slug('日本語')).toBe('')
    expect(slug('x'.repeat(40))).toHaveLength(32)
    expect(uniqueName('hacker-news', new Set(['hacker-news', 'hacker-news-2']))).toBe(
      'hacker-news-3',
    )
    expect(uniqueName('y'.repeat(32), new Set(['y'.repeat(32)]))).toBe(`${'y'.repeat(30)}-2`)

    const stack = newStack('s', 0)
    expect(deriveName(stack, new Set(), true)).toBe(false)
    go(stack, 'https://www.example.com/x')
    expect(deriveName(stack, new Set(), false)).toBe(false)
    expect(deriveName(stack, new Set(['example-com']), true)).toBe(true)
    expect(stack.name).toBe('example-com-2')
    setTitle(stack, 'Later title')
    expect(deriveName(stack, new Set(), true)).toBe(false)
    expect(stack.name).toBe('example-com-2')

    const titled = newStack('t', 0)
    go(titled, A)
    setTitle(titled, 'Hacker News')
    go(titled, B)
    setTitle(titled, 'Not the root')
    deriveName(titled, new Set(), false)
    expect(titled.name).toBe('hacker-news')
  })

  it('names a stack opened on the new-stack page after the first page reached from it', () => {
    const stack = newStack('s', 0)
    stack.startRoot = true
    go(stack, 'https://www.bing.com/')
    setTitle(stack, 'Bing')
    expect(deriveName(stack, new Set(), true)).toBe(false)
    expect(stack.name).toBeNull()
    go(stack, B)
    expect(deriveName(stack, new Set(), false)).toBe(false)
    setTitle(stack, 'Rust Docs')
    goTo(stack, stack.rootId!, 'https://www.bing.com/')
    go(stack, C)
    setTitle(stack, 'Second')
    expect(deriveName(stack, new Set(), false)).toBe(true)
    expect(stack.name).toBe('rust-docs')

    // Trimmed to its active page, the stack is an ordinary one.
    trimToActive(stack)
    expect(stack.startRoot).toBeUndefined()
  })

  it('outlines the stack for the model, keeping the path to the active page', () => {
    const stack = newStack('s', 0)
    stack.name = 'docs'
    go(stack, A)
    setTitle(stack, 'Home')
    go(stack, B)
    goTo(stack, idOf(stack, A), A)
    go(stack, C)
    setTitle(stack, 'Cee')
    expect(outline(stack)).toBe(
      [
        'Navigation stack @docs (3 pages, tree of followed links):',
        `- Home — ${A}`,
        `  - (untitled) — ${B}`,
        `  - Cee — ${C} ← current`,
      ].join('\n'),
    )
    expect(outline(stack, 2).split('\n').slice(1)).toEqual([
      `- Home — ${A}`,
      `  - Cee — ${C} ← current`,
      '… 1 more pages not shown',
    ])
  })

  it('prunes old leaves off the active path, and trims to the active node', () => {
    const stack = newStack('s', 0)
    go(stack, A)
    for (let i = 0; i < 5; i++) {
      go(stack, `${A}leaf${i}`)
      goTo(stack, idOf(stack, A), A)
    }
    go(stack, B)
    prune(stack, 4)
    expect(shape(stack)).toEqual([A, `.${A}leaf3`, `.${A}leaf4`, `.${B}`])
    trimToActive(stack)
    expect(shape(stack)).toEqual([B])
    expect(backTarget(stack)).toBeNull()
  })
})

describe('a translated page', () => {
  const inPage = (stack: Stack, url: string, entry: 'new' | 'replaced' | 'back') =>
    navigated(stack, { url, entry, target: null, inPage: true }, ++clock)
  const SK = `${B}#translated=Slovak`
  const translated = () => {
    const stack = newStack('s', 0)
    go(stack, A)
    go(stack, B)
    setTitle(stack, 'Lions')
    inPage(stack, SK, 'new')
    return stack
  }

  it('is a page under its original, with its title and the language', () => {
    const stack = translated()
    expect(shape(stack)).toEqual([A, `.${B}`, `..${SK}`])
    expect(rows(stack).map((row) => row.title)).toEqual(['', 'Lions', 'Lions (Slovak)'])
    setTitle(stack, 'Big lions')
    expect(rows(stack).at(-1)!.title).toBe('Big lions (Slovak)')
    expect(backTarget(stack)).toBe(idOf(stack, B))
    inPage(stack, B, 'back')
    expect(stack.activeId).toBe(idOf(stack, B))
    inPage(stack, SK, 'new')
    expect(rows(stack)).toHaveLength(3)
  })

  it('stays the current page when a link leads to a part of it; its links open under it', () => {
    const stack = translated()
    inPage(stack, `${B}#mane`, 'new')
    expect(shape(stack)).toEqual([A, `.${B}`, `..${SK}`])
    inPage(stack, `${B}#mane&translated=Slovak`, 'replaced')
    go(stack, C)
    expect(shape(stack)).toEqual([A, `.${B}`, `..${B}#mane&translated=Slovak`, `...${C}`])
  })
})

describe('pageRefs', () => {
  it('names pages by title slug, else host, unique in tree order', () => {
    const row = (id: number, title: string, url = 'https://www.site.example/x') => ({
      id,
      url,
      title,
      depth: 0,
      last: true,
    })
    expect(
      pageRefs([
        row(1, 'Kent Beck: Software Engineering in the Age of AI and Everything After'),
        row(2, 'Kent Beck: Software Engineering in the Age of AI and Everything After'),
        row(3, ''),
        row(4, '日本語', 'about:blank'),
      ]).map((r) => r.ref),
    ).toEqual([
      'kent-beck-software-engineering-i',
      'kent-beck-software-engineering-2',
      'site-example',
      'page',
    ])
  })
})
