// Builds a stack from its record in the stack history. Pure: no electron, Node or React imports.
import type { Stack, StackNode } from '../ipc'
import { parseStack } from './stored'

/** A recorded page as a stack is rebuilt from it. */
export interface RecordedNode {
  id: number
  url: string
  title: string
  parentId: number | null
  lastVisitedAt: number
}

/**
 * A stack without its pages: every other field, whatever they are (JSON in the record), and which
 * pages are pinned.
 */
export type StackProps = Omit<Stack, 'nodes'> & { pinned?: number[] }

export function propsOf(stack: Stack): StackProps {
  const { nodes, ...props } = stack
  const pinned = Object.values(nodes).flatMap((node) => (node.pinned ? [node.id] : []))
  return { ...props, ...(pinned.length > 0 && { pinned }) }
}

/**
 * The stack with all its recorded pages, checked like one from `stacks.json` (throws when it
 * fails). Children are in creation order. A page whose parent is gone (deleted from history) goes
 * under the root; without its root the oldest such page becomes the root. Null without pages.
 */
export function stackFromRecord(props: unknown, pages: RecordedNode[]): Stack | null {
  if (typeof props !== 'object' || props === null) throw new TypeError('a record has no stack')
  if (pages.length === 0) return null
  const stored = props as Partial<StackProps>
  const nodes: Record<number, StackNode> = {}
  const sorted = [...pages].sort((a, b) => a.id - b.id)
  const pinned = new Set(Array.isArray(stored.pinned) ? stored.pinned : [])
  for (const { id, url, title, parentId, lastVisitedAt } of sorted) {
    nodes[id] = {
      id,
      url,
      title,
      parentId,
      children: [],
      lastVisitedAt,
      ...(pinned.has(id) && { pinned: true as const }),
    }
  }
  const orphan = (node: StackNode) => node.parentId === null || !nodes[node.parentId]
  const keptRoot = stored.rootId != null && nodes[stored.rootId] !== undefined
  // Parents are older than their children, so the oldest page left never has a parent.
  const rootId = keptRoot ? stored.rootId! : Object.values(nodes).find(orphan)!.id
  for (const node of Object.values(nodes)) {
    if (node.id === rootId) node.parentId = null
    else if (orphan(node)) node.parentId = rootId
  }
  for (const node of Object.values(nodes)) {
    if (node.parentId !== null) nodes[node.parentId]!.children.push(node.id)
  }
  const latest = sorted.reduce((best, page) =>
    page.lastVisitedAt > best.lastVisitedAt ? page : best,
  )
  const activeId = stored.activeId != null && nodes[stored.activeId] ? stored.activeId : latest.id
  const { startRoot, pinned: _pinned, ...rest } = stored
  return parseStack({
    ...rest,
    nodes,
    rootId,
    activeId,
    nextNodeId: Math.max(stored.nextNodeId ?? 1, sorted[sorted.length - 1]!.id + 1),
    ...(startRoot && keptRoot && { startRoot }),
  })
}

/**
 * Puts a closed page back into its open stack, under the nearest page it came from that is still
 * there. Returns false when the record doesn't have the page.
 */
export function reopenNode(stack: Stack, pages: RecordedNode[], nodeId: number): boolean {
  if (stack.nodes[nodeId]) return true
  const recorded = new Map(pages.map((page) => [page.id, page]))
  const page = recorded.get(nodeId)
  if (!page || stack.rootId === null) return false
  let parentId = page.parentId
  // Bounded: a parent is always older than its child.
  while (parentId !== null && !stack.nodes[parentId]) {
    const next: number | null = recorded.get(parentId)?.parentId ?? null
    parentId = next !== null && next < parentId ? next : null
  }
  const parent = stack.nodes[parentId ?? stack.rootId]!
  const { id, url, title, lastVisitedAt } = page
  stack.nodes[id] = { id, url, title, parentId: parent.id, children: [], lastVisitedAt }
  parent.children = [...parent.children, id].sort((a, b) => a - b)
  return true
}
