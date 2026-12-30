import { describe, expect, it } from 'vitest'
import { propsOf, reopenNode, stackFromRecord, type RecordedNode } from './recorded'
import { newStack } from './tree'

const page = (id: number, parentId: number | null, lastVisitedAt = id): RecordedNode => ({
  id,
  parentId,
  url: `https://site.example/${id}`,
  title: `P${id}`,
  lastVisitedAt,
})
const props = { ...propsOf(newStack('s', 50)), name: 's', rootId: 1, activeId: 2, nextNodeId: 5 }
const shape = (stack: NonNullable<ReturnType<typeof stackFromRecord>>) =>
  Object.values(stack.nodes).map((node) => [node.id, node.parentId, node.children])

describe('stackFromRecord', () => {
  it('rebuilds the tree with every page, at the page it was on', () => {
    const stack = stackFromRecord(props, [page(3, 1), page(1, null), page(2, 1), page(4, 3)])!
    expect(shape(stack)).toEqual([
      [1, null, [2, 3]],
      [2, 1, []],
      [3, 1, [4]],
      [4, 3, []],
    ])
    expect(stack).toMatchObject({ id: 's', rootId: 1, activeId: 2, nextNodeId: 5 })
  })

  it('finds another root and active page when theirs were deleted from history', () => {
    const stack = stackFromRecord({ ...props, startRoot: true }, [page(3, null), page(4, null)])!
    expect(shape(stack)).toEqual([
      [3, null, [4]],
      [4, 3, []],
    ])
    expect(stack.activeId).toBe(4)
    expect(stack.startRoot).toBeUndefined()
  })

  it('keeps the pinned pages pinned', () => {
    const stack = stackFromRecord(props, [page(1, null), page(2, 1)])!
    stack.nodes[2]!.pinned = true
    const record = JSON.parse(JSON.stringify(propsOf(stack))) as unknown
    expect(record).toMatchObject({ pinned: [2] })
    const restored = stackFromRecord(record, [page(1, null), page(2, 1)])!
    expect(restored).toEqual(stack)
  })

  it('has nothing to restore without pages and rejects a broken record', () => {
    expect(stackFromRecord(props, [])).toBeNull()
    expect(() => stackFromRecord(null, [page(1, null)])).toThrow(TypeError)
    expect(() => stackFromRecord(props, [{ ...page(1, null), url: 'file:///x' }])).toThrow(
      'web URL',
    )
  })
})

describe('reopenNode', () => {
  it('puts a closed page under the nearest page still open that it came from', () => {
    const all = [page(1, null), page(2, 1), page(3, 2), page(4, 3)]
    const stack = stackFromRecord(props, all.slice(0, 2))!
    expect(reopenNode(stack, all, 4)).toBe(true)
    expect(stack.nodes[4]!.parentId).toBe(2)
    expect(stack.nodes[2]!.children).toEqual([4])
    expect(reopenNode(stack, all, 9)).toBe(false)
  })
})
