import { describe, expect, it } from 'vitest'
import { dragPage, droppedPage, holdsContext } from './page-drag'

function transfer(initial: Record<string, string> = {}) {
  const held = new Map(Object.entries(initial))
  return {
    effectAllowed: '',
    get types() {
      return [...held.keys()]
    },
    setData: (type: string, value: string) => held.set(type, value),
    getData: (type: string) => held.get(type) ?? '',
  } as unknown as DataTransfer
}

describe('page drag', () => {
  it('carries a page from a list to the prompt', () => {
    const data = transfer()
    dragPage(data, { url: 'https://a.example/', title: 'A' })
    expect(holdsContext(data)).toBe(true)
    expect(droppedPage(data)).toEqual({ url: 'https://a.example/', title: 'A' })
  })

  it('takes a link, but no other address, text or broken data', () => {
    expect(droppedPage(transfer({ 'text/uri-list': '# note\r\nhttps://a.example/x' }))).toEqual({
      url: 'https://a.example/x',
      title: '',
    })
    expect(droppedPage(transfer({ 'text/uri-list': 'file:///etc/passwd' }))).toBeNull()
    for (const own of ['{', 'null', '{"url":"javascript:alert(1)"}', '{"url":1}']) {
      expect(droppedPage(transfer({ 'application/x-antimony-page': own })), own).toBeNull()
    }
    expect(holdsContext(transfer({ 'text/plain': 'words' }))).toBe(false)
  })
})
