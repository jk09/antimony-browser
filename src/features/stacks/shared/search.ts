// Searching the pages of a stack, and all stacks. Pure: no electron, Node or React imports.

import { fold } from '../../../shared/fold'

/** A page to search: its title (may be empty) and URL. */
export interface Searchable {
  title: string
  url: string
}

/** A `[start, end)` range of a string. */
export type Range = [number, number]

/** How long the scheme (and `www.`) of `url` is: the part search skips, so `h` misses `https`. */
export const urlPrefixLength = (url: string) =>
  /^[a-z][\w+.-]*:(\/\/)?(www\.)?/i.exec(url)?.[0].length ?? 0

/** The query's words, without case and accents. */
export const queryWords = (query: string) => fold(query).split(/\s+/).filter(Boolean)

/** What a page is called: its title and URL, without the scheme. */
const namedText = (page: Searchable) =>
  fold(`${page.title}\n${page.url.slice(urlPrefixLength(page.url))}`)

/**
 * The indexes of the pages whose title or URL (without its scheme) contains every word of `query`
 * (whatever its case and accents), in order. An empty query matches nothing.
 */
export function searchPages(pages: Searchable[], query: string): number[] {
  const words = queryWords(query)
  if (words.length === 0) return []
  const hits: number[] = []
  pages.forEach((page, index) => {
    const text = namedText(page)
    if (words.every((word) => text.includes(word))) hits.push(index)
  })
  return hits
}

/** Where the query's words occur in `text`, sorted and merged, for highlighting. */
export function matchRanges(text: string, query: string): Range[] {
  const lower = fold(text)
  const ranges: Range[] = []
  for (const word of queryWords(query)) {
    for (let at = lower.indexOf(word); at !== -1; at = lower.indexOf(word, at + word.length)) {
      ranges.push([at, at + word.length])
    }
  }
  ranges.sort((a, b) => a[0] - b[0])
  const merged: Range[] = []
  for (const range of ranges) {
    const last = merged[merged.length - 1]
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1])
    else merged.push([...range])
  }
  return merged
}

/** A stack to search: its pages with what they are about, prepared when they were visited. */
export interface SearchableStack {
  id: string
  name: string
  rootTitle: string
  /** The names of the folders it is in. */
  folder?: string
  pages: (Searchable & { id: number; topics: string })[]
}

interface PreparedPage {
  id: number
  named: string
  topics: string
}

/** A stack whose texts are ready to be compared with a query. */
export interface PreparedStack {
  id: string
  name: string
  pages: PreparedPage[]
}

/** Folds the stacks' texts once, so that a search on every key press only compares them. */
export const prepareStacks = (stacks: SearchableStack[]): PreparedStack[] =>
  stacks.map(({ id, name, rootTitle, folder = '', pages }) => ({
    id,
    name: fold(`${name}\n${rootTitle}\n${folder}`),
    pages: pages.map((page) => ({
      id: page.id,
      named: namedText(page),
      topics: fold(page.topics),
    })),
  }))

/** A stack the search found, with the pages that made it match. */
export interface StackHit {
  id: string
  /** Matching pages: those whose title or URL matches first, then those matched by their topics. */
  pages: { id: number; byTopic: boolean }[]
}

/**
 * The stacks that have every word of `query` as part of a word in their name, or in their name and
 * one of their pages (title, URL, topics) together. Stacks matched by name come first, then those
 * with a page of that title or URL, then those matched by topics; else they keep their order. An
 * empty query matches nothing.
 */
export function searchStacks(stacks: PreparedStack[], query: string): StackHit[] {
  const words = queryWords(query)
  if (words.length === 0) return []
  const ranked: StackHit[][] = [[], [], []]
  for (const stack of stacks) {
    const missing = words.filter((word) => !stack.name.includes(word))
    // The name has every word: the pages listed are those that have them too.
    const wanted = missing.length === 0 ? words : missing
    const named: StackHit['pages'] = []
    const topical: StackHit['pages'] = []
    for (const { id, named: text, topics } of stack.pages) {
      if (wanted.every((word) => text.includes(word))) named.push({ id, byTopic: false })
      else if (wanted.every((word) => text.includes(word) || topics.includes(word))) {
        topical.push({ id, byTopic: true })
      }
    }
    const rank = missing.length === 0 ? 0 : named.length > 0 ? 1 : 2
    if (rank === 2 && topical.length === 0) continue
    ranked[rank]!.push({ id: stack.id, pages: [...named, ...topical] })
  }
  return ranked.flat()
}

/** The folders with every word of `query` in their names. */
export const searchFolders = <T extends { name: string }>(folders: T[], query: string): T[] => {
  const words = queryWords(query)
  return folders.filter(
    ({ name }) => words.length > 0 && words.every((w) => fold(name).includes(w)),
  )
}

/** The part of `topics` around the first of the query's words in it, about `length` long. */
export function topicExcerpt(topics: string, query: string, length = 70): string {
  const [first] = matchRanges(topics, query)
  if (!first) return ''
  const from = Math.max(0, first[0] - Math.floor(length / 3))
  const begin = topics.lastIndexOf(' ', from) + 1
  const end = Math.max(first[1], begin + length)
  return `${begin > 0 ? '…' : ''}${topics.slice(begin, end).trim()}${end < topics.length ? '…' : ''}`
}
