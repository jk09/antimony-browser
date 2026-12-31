import { describe, expect, it } from 'vitest'
import { stackColors, type Stack } from '../ipc'
import { badgeLook, giveLook, isSiteIcon, SiteIcons, siteLetter } from './look'
import { navigated, newStack } from './tree'

type Look = Pick<Stack, 'color'>
const image = (name: string) => `data:image/png;base64,${name}`

const visit = (stack: Stack, url: string) =>
  navigated(stack, { url, entry: 'new', target: null, branch: false, inPage: false }, 1)

describe('giveLook', () => {
  it('spreads the colours, neighbours in different ones', () => {
    const stacks: Look[] = []
    for (let i = 0; i < 50; i++) stacks.push(giveLook({} as Look, stacks))
    expect(new Set(stacks.slice(0, 8).map((s) => s.color)).size).toBe(stackColors.length)
    stacks.slice(1).forEach((s, i) => expect(s.color).not.toBe(stacks[i]!.color))
  })

  it('keeps the colour a stack has', () => {
    expect(giveLook({ color: 'red' } as Look, [{ color: 'red' }])).toEqual({ color: 'red' })
  })
})

describe('the icon of a stack', () => {
  it('is its root page’s, not that of a page opened from it', () => {
    const icons = new SiteIcons([])
    const stack = newStack('s', 1)
    visit(stack, 'https://www.news.example/')
    icons.found(stack, image('news'))
    visit(stack, 'https://shop.example/')
    icons.found(stack, image('shop'))
    icons.settle(stack)
    expect(stack.siteIcon).toEqual({ host: 'news.example', image: image('news') })
  })

  it('is the home page’s until a page is opened from it', () => {
    const icons = new SiteIcons([])
    const stack = { ...newStack('s', 1), startRoot: true }
    visit(stack, 'https://home.example/')
    icons.found(stack, image('home'))
    expect(stack.siteIcon?.image).toBe(image('home'))
    visit(stack, 'https://news.example/')
    icons.settle(stack)
    expect(stack.siteIcon).toBeUndefined()
    icons.found(stack, image('news'))
    expect(stack.siteIcon?.image).toBe(image('news'))
  })

  it('is the search engine’s only until the search leads to a page', () => {
    const icons = new SiteIcons([])
    const stack = newStack('s', 1)
    visit(stack, 'https://www.bing.com/search?q=netflix')
    icons.found(stack, image('bing'))
    expect(stack.siteIcon?.image).toBe(image('bing'))
    visit(stack, 'https://www.netflix.com/')
    icons.settle(stack)
    expect(stack.siteIcon).toBeUndefined()
    icons.found(stack, image('netflix'))
    expect(stack.siteIcon?.image).toBe(image('netflix'))
  })

  it('comes from another page of the same site when the root’s isn’t known', () => {
    const stack = newStack('s', 1)
    visit(stack, 'https://news.example/')
    visit(stack, 'https://news.example/a')
    const icons = new SiteIcons([])
    icons.found(stack, image('news'))
    icons.settle(stack)
    expect(stack.siteIcon?.image).toBe(image('news'))
    const other = newStack('t', 1)
    visit(other, 'https://news.example/b')
    icons.settle(other)
    expect(other.siteIcon?.image).toBe(image('news'))
    icons.clear()
    delete other.siteIcon
    icons.settle(other)
    expect(other.siteIcon).toBeUndefined()
  })

  it('gives way to the one the user chose, and to the site’s letter without one', () => {
    const siteIcon = { host: 'a.example', image: image('a') }
    expect(badgeLook({ ownIcon: 'cup', siteIcon }, 'https://a.example/')).toEqual({
      icon: 'cup',
      siteIcon: image('a'),
      letter: 'A',
    })
    expect(badgeLook({}, 'https://www.zeit.de/x')).toEqual({ letter: 'Z' })
    expect(siteLetter('')).toBe('')
  })

  it('is only ever a small PNG', () => {
    expect(isSiteIcon({ host: 'a', image: image('abc=') })).toBe(true)
    expect(isSiteIcon({ host: 'a', image: 'https://a.example/icon.png' })).toBe(false)
    expect(isSiteIcon({ host: 'a', image: 'data:image/svg+xml;base64,abc' })).toBe(false)
    expect(isSiteIcon({ host: 'a', image: image('a'.repeat(20_000)) })).toBe(false)
  })
})
