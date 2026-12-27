/** What to type here instead of another browser's internal page. */
const equivalents: [names: RegExp, instead: string][] = [
  [/^(settings|preferences|config|flags)/, '/settings shows and changes the settings.'],
  [/^history/, '/history shows the pages you visited.'],
  [/^(bookmarks|favorites)/, '/note bookmarks this page, and /history finds it again.'],
  [/^(passwords|password-manager)/, '/passwords shows your saved logins.'],
  [/^(newtab|new-tab|home|blank)/, '/home sets the page new tabs open at.'],
  [/^(help|about|version)/, '/help shows what you can do here.'],
]

/**
 * For an internal address of another browser (`chrome://settings`, `about:blank`), a sentence on
 * what to use instead; null for any other text.
 */
export function specialPageHint(text: string): string | null {
  const match = /^(chrome|edge|brave|opera|vivaldi|about):(?:\/\/)?([a-z-]*)\S*$/i.exec(text.trim())
  if (!match) return null
  const [, scheme, page] = match
  const prefix = scheme!.toLowerCase() === 'about' ? 'about:' : `${scheme!.toLowerCase()}://`
  const instead = equivalents.find(([names]) => names.test(page!.toLowerCase()))?.[1]
  return `${prefix} pages belong to other browsers. ${instead ? `Here, ${instead}` : 'Antimony has no such page; type / to see what it has.'}`
}
