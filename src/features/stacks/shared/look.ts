// Stacks' colours and icons: validation and defaults. Pure: no electron, Node or React imports.
import {
  stackColors,
  stackIcons,
  type SiteIcon,
  type Stack,
  type StackColor,
  type StackIconName,
  type StackLook,
} from '../ipc'
import { hostOf, namingNode } from './tree'

/** Far more than a 32-pixel PNG needs. */
const MAX_ICON_LENGTH = 12_000

export const isStackColor = (value: unknown): value is StackColor =>
  (stackColors as readonly unknown[]).includes(value)

export const isStackIcon = (value: unknown): value is StackIconName =>
  (stackIcons as readonly unknown[]).includes(value)

export function isSiteIcon(value: unknown): value is SiteIcon {
  if (typeof value !== 'object' || value === null) return false
  const { host, image } = value as Partial<Record<keyof SiteIcon, unknown>>
  return (
    typeof host === 'string' &&
    typeof image === 'string' &&
    image.length <= MAX_ICON_LENGTH &&
    /^data:image\/png;base64,[\w+/]+=*$/.test(image)
  )
}

export type LookedStack = Stack & Required<Pick<Stack, 'color'>>

/** Fills in a missing colour: the one the fewest `others` have, the first of the list on a tie. */
export function giveLook<T extends Pick<Stack, 'color'>>(
  stack: T,
  others: Iterable<Pick<Stack, 'color'>>,
): T & { color: StackColor } {
  const rest = [...others].filter((other) => other !== stack)
  const count = (color: StackColor) => rest.filter((other) => other.color === color).length
  stack.color ??= stackColors.reduce((best, color) => (count(color) < count(best) ? color : best))
  return stack as T & { color: StackColor }
}

/** The page a stack's icon comes from: the one it is named after, until then the home page. */
export const iconNode = (stack: Stack) =>
  namingNode(stack) ?? (stack.rootId === null ? null : (stack.nodes[stack.rootId] ?? null))

/** Whose icon a page has: its host without `www.`, with the port, if any. */
const siteOf = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** The first letter or digit of an address's host, for a site without an icon. */
export const siteLetter = (url: string): string =>
  (/[\p{L}\p{N}]/u.exec(hostOf(url))?.[0] ?? '').toUpperCase()

/** What the badge shows of a stack whose first page is at `url`, besides the colour. */
export const badgeLook = (
  { ownIcon, siteIcon }: Pick<Stack, 'ownIcon' | 'siteIcon'>,
  url: string,
): Omit<StackLook, 'color'> => ({
  ...(ownIcon && { icon: ownIcon }),
  ...(siteIcon && { siteIcon: siteIcon.image }),
  letter: siteLetter(url),
})

/**
 * The icons of sites seen since the start, and which stack shows which. A page's icon goes to its
 * stack when it is the page the stack is named after, and to any stack of the same site without one.
 */
export class SiteIcons {
  private readonly byHost = new Map<string, string>()

  constructor(stacks: Iterable<Stack>) {
    for (const { siteIcon } of stacks) if (siteIcon) this.byHost.set(siteIcon.host, siteIcon.image)
  }

  /** The active page of `stack` has this icon. */
  found(stack: Stack, image: string): void {
    const page = stack.activeId === null ? undefined : stack.nodes[stack.activeId]
    if (!page) return
    const icon = { host: siteOf(page.url), image }
    if (!isSiteIcon(icon)) return
    this.byHost.set(icon.host, image)
    if (page === iconNode(stack)) stack.siteIcon = icon
  }

  /** After any change to a stack: drops the icon of a site it no longer starts at, fills in one. */
  settle(stack: Stack): void {
    const page = iconNode(stack)
    const host = page ? siteOf(page.url) : ''
    if (stack.siteIcon?.host === host) return
    const image = this.byHost.get(host)
    if (image === undefined) delete stack.siteIcon
    else stack.siteIcon = { host, image }
  }

  /** Which sites were seen is history, too. */
  clear(): void {
    this.byHost.clear()
  }
}
