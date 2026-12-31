import type { BookmarkPort, StackInfo, StackPageInfo, StackPort } from '../../agent/main'
import { plain, summarize, type Change } from '../shared/changes'

/** What each change of an allowed list did, for the script. */
export type ChangeResult = { ok: true } | { ok: false; error: string }

/** A checked list: what the user is asked, and what happens if they allow it. */
export interface Plan {
  summary: string
  /** Every tab, page and address in full. */
  lines: string[]
  /** To be called once. What changed since the list was made is left alone. */
  apply(): ChangeResult[]
}

export interface ChangePorts {
  tabs: StackPort | null
  bookmarks: BookmarkPort | null
  /** Opens a page in a tab of its own. */
  open(url: string): void
  /** Whether the run was given this address. */
  knows(url: string): boolean
}

const CHANGED = 'It changed since the user was asked.'
/** The same pages in the same order: the tab the user was asked about. */
const print = (tab: StackInfo) => tab.pages.map((page) => page.url).join('\n')

function tabNamed(tabs: StackPort | null, name: string): StackInfo {
  if (!tabs) throw new TypeError('The tabs are not available.')
  // The result of a script isn't in the list the script gets.
  const tab = tabs.list().find((candidate) => candidate.name === name && !candidate.script)
  if (!name || !tab) throw new TypeError(`No tab is named ${name}.`)
  return tab
}

/** The page a script names by the `ref` it got, also as `@tab/ref`. */
function pageOf(tab: StackInfo, ref: string): StackPageInfo {
  const bare = ref.replace(`@${tab.name}/`, '')
  const page = tab.pages.find((candidate) => candidate.ref === bare || candidate.ref === ref)
  if (!page) throw new TypeError(`The tab ${tab.name} has no page ${ref}.`)
  return page
}

/** A tab by its name and the page it shows, which is what the user knows it by. */
function tabLine(tab: StackInfo): string {
  const shown = tab.pages.find((page) => page.active) ?? tab.pages[0]
  const count = `${tab.pages.length} page${tab.pages.length === 1 ? '' : 's'}`
  return `“${tab.name}” (${shown ? `${plain(shown.title) || 'no title'}, ${shown.url}; ` : ''}${count})`
}

/** Checks a list against the tabs open now; throws a TypeError, and asks nothing, if an entry is wrong. */
export function planChanges(changes: Change[], ports: ChangePorts): Plan {
  /** The tabs named, as they are when the user is asked. */
  const asked = new Map<string, string>()
  const pages = new Map<Change, StackPageInfo>()
  const seen = (name: string) => {
    const tab = tabNamed(ports.tabs, name)
    asked.set(name, print(tab))
    return tab
  }
  const line = (change: Change): string => {
    switch (change.do) {
      case 'open':
        return `Open ${change.url}${ports.knows(change.url) ? '' : ' (an address the script made)'}`
      case 'group': {
        const names = change.tabs.map((name) => tabLine(seen(name))).join(', ')
        return change.folder
          ? `Put ${names} into the folder “${change.folder}”`
          : `Take ${names} out of the folder`
      }
      case 'rename':
        return `Rename ${tabLine(seen(change.tab))} to “${change.name}”`
      case 'move':
        return `Move ${tabLine(seen(change.tab))} to position ${change.position}`
      case 'close': {
        const tab = seen(change.tab)
        if (change.page === undefined) return `Close the tab ${tabLine(tab)}`
        const page = pageOf(tab, change.page)
        pages.set(change, page)
        return `Close the page “${plain(page.title)}” in “${tab.name}”: ${page.url}`
      }
      case 'bookmark':
        return `Bookmark ${change.url}${change.note ? ` with the note “${change.note}”` : ''}`
    }
  }
  const lines = changes.map((change, index) => {
    try {
      return line(change)
    } catch (error) {
      throw new TypeError(`Change ${index + 1}: ${error instanceof Error ? error.message : ''}`, {
        cause: error,
      })
    }
  })

  const apply = () => {
    const { tabs } = ports
    // Looked at once, before the first change: later ones see what the list itself did.
    const now = new Map(tabs?.list().map((tab) => [tab.name, print(tab)]))
    const changed = new Set(
      [...asked].filter(([name, was]) => now.get(name) !== was).map(([n]) => n),
    )
    /** Names given by the list itself. */
    const renamed = new Map<string, string>()
    const nameNow = (name: string) => {
      if (changed.has(name)) throw new TypeError(CHANGED)
      return renamed.get(name) ?? name
    }
    const gone = (done: boolean) => {
      if (!done) throw new TypeError(CHANGED)
    }
    const run = (change: Change): void => {
      switch (change.do) {
        case 'open':
          return ports.open(change.url)
        case 'group': {
          if (!tabs?.folders) throw new TypeError('Folders are not available.')
          tabs.folders.group(change.tabs.map(nameNow), change.folder)
          return
        }
        case 'rename': {
          const result = tabs?.rename(nameNow(change.tab), change.name)
          if (!result) throw new TypeError(CHANGED)
          if (!result.asked) throw new TypeError('A name needs letters or digits.')
          renamed.set(change.tab, result.name)
          return
        }
        case 'move':
          return gone(!!tabs?.move(nameNow(change.tab), change.position))
        case 'close': {
          const name = nameNow(change.tab)
          const page = pages.get(change)
          if (!page) return gone(!!tabs?.close(name))
          // Closing another page can change the refs, not the addresses.
          const open = tabs?.list().find((tab) => tab.name === name)?.pages ?? []
          const same = open.filter((candidate) => candidate.url === page.url)
          const target = same.find((candidate) => candidate.ref === page.ref) ?? same[0]
          return gone(!!target && !!tabs?.closePage(name, target.ref, false))
        }
        case 'bookmark':
          if (!ports.bookmarks?.add(change.url, change.note)) {
            throw new TypeError('Only pages in the history can be bookmarked.')
          }
      }
    }
    return changes.map((change): ChangeResult => {
      try {
        run(change)
        return { ok: true }
      } catch (error) {
        if (error instanceof TypeError) return { ok: false, error: error.message }
        console.error(`Could not ${change.do} for a script`, error)
        return { ok: false, error: 'The browser could not do that.' }
      }
    })
  }
  return { summary: summarize(changes), lines, apply }
}
