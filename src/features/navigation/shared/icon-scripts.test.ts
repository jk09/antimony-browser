// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { iconCandidates } from './icon-scripts'

const found = (head: string) => {
  document.head.innerHTML = head
  return iconCandidates({ size: 32 }).map((url) => url.replace(/^.*\//, ''))
}

afterEach(() => {
  document.head.innerHTML = ''
  vi.unstubAllGlobals()
})

describe('iconCandidates', () => {
  it('prefers a vector icon, then the smallest one large enough', () => {
    expect(
      found(`<link rel="apple-touch-icon" href="/touch.png">
        <link rel="stylesheet" href="/style.css">
        <link rel="shortcut icon" href="/plain.ico">
        <link rel="icon" sizes="16x16" href="/16.png">
        <link rel="icon" sizes="192x192" href="/192.png">
        <link rel="icon" sizes="48x48" href="/48.png">
        <link rel="icon" sizes="any" type="image/svg+xml" href="/icon">`),
    ).toEqual(['icon', '48.png', '192.png', 'plain.ico', '16.png', 'touch.png'])
  })

  it('leaves out icons for the other colour scheme', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('light') }))
    expect(
      found(`<link rel="icon" media="(prefers-color-scheme: dark)" href="/dark.png">
        <link rel="icon" media="(prefers-color-scheme: light)" href="/light.png">`),
    ).toEqual(['light.png'])
  })
})
