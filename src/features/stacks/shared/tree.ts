// Pure operations on a stack's tree: no electron, Node or React imports.
import { sameDocument, translationIn } from '../../../shared/translated-url'
import type { Stack, StackNode, StackPageRow, StackRow } from '../ipc'

export const MAX_STACKS = 50
export const MAX_NODES = 500
export const OUTLINE_LIMIT = 200
export const NAME_MAX = 32

/** How a navigation changed the tab's session history (navigation's `EntryChange`). */
export type EntryChange = 'new' | 'replaced' | 'back' | 'forward'

const languageOf = (url: string) => translationIn(url)?.toLowerCase()

/** The same page: equal URLs ignoring the fragment. A page's translation is a page of its own. */
export const samePage = (a: string, b: string) =>
  sameDocument(a, b) && languageOf(a) === languageOf(b)

/** A translated page has the title of its original; the language tells them apart. */
const titleOf = (url: string, title: string) => {
  const language = translationIn(url)
  return language && title ? `${title} (${language})` : title
}

export function newStack(id: string, now: number): Stack {
  return { id, name: null, nodes: {}, rootId: null, activeId: null, nextNodeId: 1, lastUsedAt: now }
}

export const nodeCount = (stack: Stack) => Object.keys(stack.nodes).length

export const activeNode = (stack: Stack): StackNode | null =>
  stack.activeId === null ? null : (stack.nodes[stack.activeId] ?? null)

function activate(stack: Stack, node: StackNode, url: string | null, now: number) {
  stack.activeId = node.id
  node.lastVisitedAt = now
  if (url !== null) node.url = url
}

/** Adds a child of the active node (or the root of an empty stack) and makes it active. */
function addChild(stack: Stack, url: string, now: number): StackNode {
  const parent = activeNode(stack)
  // The translation of a page is the same document, which won't tell its title again.
  const original = parent && !translationIn(parent.url) && sameDocument(parent.url, url)
  const node: StackNode = {
    id: stack.nextNodeId++,
    url,
    title: original && translationIn(url) ? titleOf(url, parent.title) : '',
    parentId: parent?.id ?? null,
    children: [],
    lastVisitedAt: now,
  }
  stack.nodes[node.id] = node
  if (parent) parent.children.push(node.id)
  else stack.rootId = node.id
  stack.activeId = node.id
  return node
}

/**
 * The node already showing `url` that a navigation from `current` goes to: one of its children,
 * else the nearest ancestor, else the most recently visited node anywhere in the stack.
 */
function knownPage(stack: Stack, current: StackNode, url: string): StackNode | undefined {
  const shows = (node: StackNode) => samePage(node.url, url)
  return (
    current.children.map((id) => stack.nodes[id]!).find(shows) ??
    pathTo(stack, current.parentId)
      .reverse()
      .map((id) => stack.nodes[id]!)
      .find(shows) ??
    Object.values(stack.nodes)
      .filter(shows)
      .sort((a, b) => b.lastVisitedAt - a.lastVisitedAt)[0]
  )
}

/**
 * A navigation from the active node: the same page stays, a page already in the stack is reused,
 * else a new child. With `branch` only the active node's children are reused.
 */
function follow(stack: Stack, url: string, now: number, branch: boolean) {
  const current = activeNode(stack)
  if (!current) {
    addChild(stack, url, now)
    return
  }
  if (samePage(current.url, url)) {
    activate(stack, current, url, now)
    return
  }
  const known = branch
    ? current.children.map((id) => stack.nodes[id]!).find((node) => samePage(node.url, url))
    : knownPage(stack, current, url)
  if (known) activate(stack, known, url, now)
  else addChild(stack, url, now)
}

/**
 * Applies a committed navigation of the stack's tab. `target`: the node the navigation was started
 * from (a click in the tree, back/forward, a restore); it becomes active and the tree keeps its shape.
 * `branch`: the user typed the address or pressed Ctrl/Cmd+T, so the page goes under the active node
 * even if it's elsewhere in the stack. `inPage`: the document stayed (a fragment, pushState).
 */
export function navigated(
  stack: Stack,
  {
    url,
    entry,
    target,
    branch = false,
    inPage = false,
  }: {
    url: string
    entry: EntryChange
    target: number | null
    branch?: boolean
    inPage?: boolean
  },
  now: number,
): void {
  const targeted = target === null ? undefined : stack.nodes[target]
  if (targeted) {
    activate(stack, targeted, url, now)
    return
  }
  const current = activeNode(stack)
  if (!current) {
    addChild(stack, url, now)
    return
  }
  // A link to a part of a translated page stays in the translation (translate marks it again).
  const moved = entry === 'back' || entry === 'forward'
  if (inPage && !moved && translationIn(current.url) && !translationIn(url)) {
    if (sameDocument(current.url, url)) {
      activate(stack, current, null, now)
      return
    }
  }
  switch (entry) {
    case 'replaced':
      activate(stack, current, url, now)
      return
    case 'back': {
      // The page went back by itself (history.back()): the nearest ancestor showing that page.
      for (let id = current.parentId; id !== null; id = stack.nodes[id]!.parentId) {
        const ancestor = stack.nodes[id]!
        if (samePage(ancestor.url, url)) {
          activate(stack, ancestor, url, now)
          return
        }
      }
      follow(stack, url, now, branch)
      return
    }
    case 'forward':
    case 'new':
      follow(stack, url, now, branch)
      return
  }
}

export function setTitle(stack: Stack, title: string): void {
  const node = activeNode(stack)
  if (node) node.title = titleOf(node.url, title)
}

/** The node back goes to: the active node's parent. */
export const backTarget = (stack: Stack): number | null => activeNode(stack)?.parentId ?? null

/** The node forward goes to: the active node's most recently visited child. */
export function forwardTarget(stack: Stack): number | null {
  const children = (activeNode(stack)?.children ?? []).map((id) => stack.nodes[id]!)
  if (children.length === 0) return null
  return children.reduce((best, child) => (child.lastVisitedAt > best.lastVisitedAt ? child : best))
    .id
}

/** Lowercase without accents, other non-alphanumerics → `-`, at most `NAME_MAX` characters; '' if nothing is left. */
export function slug(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, NAME_MAX)
    .replace(/-+$/, '')
}

/** `base`, or `base-2`, `base-3`… if another stack has it, still at most `NAME_MAX` characters. */
export function uniqueName(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) {
    const suffix = `-${n}`
    const name = `${base.slice(0, NAME_MAX - suffix.length).replace(/-+$/, '')}${suffix}`
    if (!taken.has(name)) return name
  }
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/**
 * The page a stack is named after: its root, or the root's first child when the root is the
 * new-stack page (null until there is one).
 */
export function namingNode(stack: Stack): StackNode | null {
  const root = stack.rootId === null ? undefined : stack.nodes[stack.rootId]
  if (!root) return null
  if (!stack.startRoot) return root
  const first = root.children[0]
  return first === undefined ? null : (stack.nodes[first] ?? null)
}

/**
 * Names the stack once its naming node has a title (or, with `useHost`, from its host); a named
 * stack keeps its name. Returns whether the name was set.
 */
export function deriveName(stack: Stack, taken: Set<string>, useHost: boolean): boolean {
  if (stack.name !== null) return false
  const root = namingNode(stack)
  if (!root) return false
  const base = slug(root.title) || (useHost ? slug(hostOf(root.url)) : '')
  if (!base) return false
  stack.name = uniqueName(base, taken)
  return true
}

/** The tree in depth-first order, children in creation order. */
export function rows(stack: Stack): StackRow[] {
  const result: StackRow[] = []
  if (stack.rootId === null) return result
  const todo: { id: number; depth: number; last: boolean }[] = [
    { id: stack.rootId, depth: 0, last: true },
  ]
  while (todo.length > 0) {
    const { id, depth, last } = todo.pop()!
    const node = stack.nodes[id]!
    result.push({
      id,
      url: node.url,
      title: node.title,
      depth,
      last,
      ...(node.pinned && { pinned: true as const }),
    })
    for (let i = node.children.length - 1; i >= 0; i--) {
      todo.push({ id: node.children[i]!, depth: depth + 1, last: i === node.children.length - 1 })
    }
  }
  return result
}

/** Rows with each page's `@stack/<ref>`: the title's slug (else the host's), unique in tree order. */
export function pageRefs(all: StackRow[]): StackPageRow[] {
  const taken = new Set<string>()
  return all.map((row) => {
    const ref = uniqueName(slug(row.title) || slug(hostOf(row.url)) || 'page', taken)
    taken.add(ref)
    return { ...row, ref }
  })
}

/** The page `ref` names, as text for the model, or null if the stack has no such page. */
export function pageOutline(stack: Stack, ref: string): string | null {
  const row = pageRefs(rows(stack)).find((candidate) => candidate.ref === ref)
  if (!row) return null
  const current = row.id === stack.activeId ? ' (the stack’s current page)' : ''
  return [
    `Page @${stack.name ?? ''}/${ref} in navigation stack @${stack.name ?? ''}${current}:`,
    `${row.title || '(untitled)'} — ${row.url}`,
  ].join('\n')
}

/** Node ids from the root to `id`. */
export function pathTo(stack: Stack, id: number | null): number[] {
  const path: number[] = []
  for (let at = id; at !== null && stack.nodes[at]; at = stack.nodes[at]!.parentId) path.unshift(at)
  return path
}

/** The stack as text for the model: one line per page, indented by depth, the current one marked. */
export function outline(stack: Stack, limit = OUTLINE_LIMIT): string {
  const all = rows(stack)
  const keep = new Set(pathTo(stack, stack.activeId))
  for (const row of all) {
    if (keep.size >= limit) break
    keep.add(row.id)
  }
  const lines = [
    `Navigation stack @${stack.name ?? ''} (${all.length} pages, tree of followed links):`,
  ]
  for (const row of all) {
    if (!keep.has(row.id)) continue
    const current = row.id === stack.activeId ? ' ← current' : ''
    lines.push(`${'  '.repeat(row.depth)}- ${row.title || '(untitled)'} — ${row.url}${current}`)
  }
  if (keep.size < all.length) lines.push(`… ${all.length - keep.size} more pages not shown`)
  return lines.join('\n')
}

/**
 * Drops the least recently visited leaves that aren't on the path to the active node until the
 * stack has at most `max` nodes; pinned ones only when no other is left.
 */
export function prune(stack: Stack, max = MAX_NODES): void {
  while (nodeCount(stack) > max) {
    const path = new Set(pathTo(stack, stack.activeId))
    let victim: StackNode | null = null
    for (const node of Object.values(stack.nodes)) {
      if (node.children.length > 0 || path.has(node.id)) continue
      if (
        !victim ||
        (victim.pinned && !node.pinned) ||
        (victim.pinned === node.pinned && node.lastVisitedAt < victim.lastVisitedAt)
      ) {
        victim = node
      }
    }
    if (!victim) return
    const parent = victim.parentId === null ? null : stack.nodes[victim.parentId]
    if (parent) parent.children = parent.children.filter((id) => id !== victim.id)
    delete stack.nodes[victim.id]
  }
}

/** Keeps only the active node, as the root (history cleared). */
export function trimToActive(stack: Stack): void {
  const node = activeNode(stack)
  if (!node) {
    stack.nodes = {}
    stack.rootId = null
    delete stack.startRoot
    return
  }
  stack.nodes = { [node.id]: { ...node, parentId: null, children: [] } }
  stack.rootId = node.id
  delete stack.startRoot
}

/** The node and every node under it, parents before their children. */
export function branchOf(stack: Stack, nodeId: number): StackNode[] {
  const branch: StackNode[] = []
  const queue = [nodeId]
  while (queue.length > 0) {
    const node = stack.nodes[queue.pop()!]!
    branch.push(node)
    queue.push(...node.children)
  }
  return branch
}

/**
 * Removes a node below the root and every node under it. If the active node was among them its
 * parent becomes active; returns whether that happened (the caller loads the parent).
 */
export function removeBranch(stack: Stack, nodeId: number): boolean {
  const node = stack.nodes[nodeId]
  if (!node || node.parentId === null) throw new RangeError('removeBranch expects a non-root node')
  const parent = stack.nodes[node.parentId]!
  const branch = branchOf(stack, nodeId)
  parent.children = parent.children.filter((id) => id !== nodeId)
  for (const { id } of branch) delete stack.nodes[id]
  if (stack.activeId === null || !branch.some(({ id }) => id === stack.activeId)) return false
  stack.activeId = parent.id
  return true
}

/**
 * Puts back what `removeBranch` took out: `branch` is `branchOf` from before. Children are in
 * creation order, so it lands where it was. The page it was opened from must still be there.
 */
export function restoreBranch(stack: Stack, branch: StackNode[]): void {
  const top = branch[0]
  const parent = top && top.parentId !== null ? stack.nodes[top.parentId] : undefined
  if (!parent) throw new RangeError('restoreBranch expects a branch whose parent is in the stack')
  for (const node of branch) stack.nodes[node.id] = node
  parent.children = [...parent.children, top!.id].sort((a, b) => a - b)
}

/** What `cutAround` took out, and what `rejoin` needs to put it back. */
export interface CutBranch {
  /** The closed page first, parents before their children. */
  nodes: StackNode[]
  keptId: number
  /** The page the kept one was opened from. */
  keptParentId: number
  startRoot: boolean
}

/** Whether the page the stack shows was opened, directly or not, from this one. */
export const isAboveActive = (stack: Stack, nodeId: number): boolean =>
  nodeId !== stack.activeId && pathTo(stack, stack.activeId).includes(nodeId)

/**
 * Removes a node above the active one and every node under it, except the active node with the
 * pages opened from it: that takes the removed node's place, as the root if it was the root.
 */
export function cutAround(stack: Stack, nodeId: number): CutBranch {
  if (!isAboveActive(stack, nodeId))
    throw new RangeError('cutAround expects a node above the active')
  const top = stack.nodes[nodeId]!
  const kept = activeNode(stack)!
  const staying = new Set(branchOf(stack, kept.id).map(({ id }) => id))
  const cut: CutBranch = {
    nodes: branchOf(stack, nodeId).filter(({ id }) => !staying.has(id)),
    keptId: kept.id,
    keptParentId: kept.parentId!,
    startRoot: stack.startRoot === true,
  }
  for (const { id } of cut.nodes) delete stack.nodes[id]
  replaceChild(stack, top, kept)
  // The kept page isn't the home page a new stack opened at: the stack is named after it.
  if (top.parentId === null) delete stack.startRoot
  return cut
}

/** Puts `by` where `node` is: under its parent, among its children in creation order, or the root. */
function replaceChild(stack: Stack, node: StackNode, by: StackNode): void {
  by.parentId = node.parentId
  if (node.parentId === null) {
    stack.rootId = by.id
    return
  }
  const parent = stack.nodes[node.parentId]!
  parent.children = [...parent.children.filter((id) => id !== node.id), by.id].sort((a, b) => a - b)
}

/** Whether the kept page still is where `cutAround` put it, so `rejoin` can undo that. */
export const canRejoin = (stack: Stack, { nodes, keptId }: CutBranch): boolean =>
  stack.nodes[keptId] !== undefined && stack.nodes[keptId].parentId === nodes[0]!.parentId

/** Puts back what `cutAround` took out; the kept page goes back under the page it was opened from. */
export function rejoin(stack: Stack, cut: CutBranch): void {
  if (!canRejoin(stack, cut)) throw new RangeError('rejoin expects the kept page where it was put')
  const kept = stack.nodes[cut.keptId]!
  const top = cut.nodes[0]!
  replaceChild(stack, kept, top)
  for (const node of cut.nodes) stack.nodes[node.id] = node
  // The removed parent still lists it among its children.
  kept.parentId = cut.keptParentId
  if (top.parentId === null && cut.startRoot) stack.startRoot = true
}

/** Every node's children from the nodes' parents, in creation order. */
function relink(stack: Stack): void {
  const nodes = Object.values(stack.nodes).sort((a, b) => a.id - b.id)
  for (const node of nodes) node.children = []
  for (const node of nodes) {
    if (node.parentId !== null) stack.nodes[node.parentId]!.children.push(node.id)
  }
}

/**
 * Removes exactly these nodes. One that stays goes under its nearest ancestor that stays. If the
 * root goes, the oldest page left without an ancestor becomes the root (parents are older than
 * their children) and the others go under it. If the active node goes, its nearest staying ancestor
 * becomes active, else the root; returns whether that happened (the caller loads it). Without any
 * node left the caller closes the stack.
 */
export function removeNodes(stack: Stack, ids: ReadonlySet<number>): boolean {
  const staying = Object.values(stack.nodes)
    .filter((node) => !ids.has(node.id))
    .sort((a, b) => a.id - b.id)
  const nearest = (id: number | null) =>
    pathTo(stack, id)
      .reverse()
      .find((at) => !ids.has(at)) ?? null
  const parents = new Map(staying.map((node) => [node.id, nearest(node.parentId)]))
  const before = stack.activeId
  const active = nearest(before)
  const rootId = staying.find((node) => parents.get(node.id) === null)?.id ?? null
  if (rootId !== stack.rootId) delete stack.startRoot
  for (const node of staying) {
    node.parentId = node.id === rootId ? null : (parents.get(node.id) ?? rootId)
  }
  stack.nodes = Object.fromEntries(staying.map((node) => [node.id, node]))
  stack.rootId = rootId
  stack.activeId = active ?? rootId
  relink(stack)
  return stack.activeId !== before
}

/** What `closeUnpinned` took out, and what `putBack` needs to undo it. */
export interface ClosedUnpinned {
  /** In tree order. */
  nodes: StackNode[]
  /** The pinned pages: what each was opened from, and where it was put. */
  kept: { id: number; before: number | null; after: number | null }[]
  rootId: number
  startRoot: boolean
  /** The page shown since. */
  activeId: number
}

/** Removes every node that isn't pinned; null, and nothing removed, if none is pinned or all are. */
export function closeUnpinned(stack: Stack): ClosedUnpinned | null {
  const all = rows(stack).map(({ id }) => stack.nodes[id]!)
  const nodes = all.filter((node) => !node.pinned)
  if (nodes.length === 0 || nodes.length === all.length) return null
  const pinned = all.filter((node) => node.pinned)
  const before = pinned.map((node) => node.parentId)
  const { rootId, startRoot } = stack
  removeNodes(stack, new Set(nodes.map(({ id }) => id)))
  return {
    nodes,
    kept: pinned.map((node, n) => ({
      id: node.id,
      before: before[n] ?? null,
      after: node.parentId,
    })),
    rootId: rootId!,
    startRoot: startRoot === true,
    activeId: stack.activeId!,
  }
}

/** Whether the pinned pages still are where `closeUnpinned` put them, so `putBack` can undo it. */
export const canPutBack = (stack: Stack, { kept }: ClosedUnpinned): boolean =>
  kept.every(({ id, after }) => stack.nodes[id]?.parentId === after)

/** Puts back what `closeUnpinned` took out; pages opened since stay where they are. */
export function putBack(stack: Stack, closed: ClosedUnpinned): void {
  if (!canPutBack(stack, closed)) {
    throw new RangeError('putBack expects the pinned pages where they were put')
  }
  for (const node of closed.nodes) stack.nodes[node.id] = node
  for (const { id, before } of closed.kept) stack.nodes[id]!.parentId = before
  stack.rootId = closed.rootId
  if (closed.startRoot) stack.startRoot = true
  relink(stack)
}
