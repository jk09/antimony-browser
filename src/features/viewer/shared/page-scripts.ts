/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
// Fixed scripts run in the page's isolated world 1005. Each is serialized with toString() and
// called with JSON arguments, so it must not reference anything outside its own body.
import type { ViewerStyle } from './settings'

/** What the scripts keep in the isolated world while the page is simplified. */
interface Viewer {
  /** The copy; closed to the page, here for tests. */
  shadow: ShadowRoot
  restyle(style: ViewerStyle): void
  /** Reads the page again; whether there was something to show. */
  refresh(): boolean
  leave(): void
}
type World = typeof globalThis & { antimonyViewer?: Viewer }

/**
 * Shows the page's main content in a plain column over the page, and keeps it up to date while the
 * page changes. The page itself stays as it was underneath: laid out, but `inert`, so that neither
 * the keyboard nor find in page reaches it. Returns whether there was something to show; if not,
 * the page is shown as it is until it has something.
 *
 * Only a fixed list of elements and attributes is copied, into a closed shadow root: no scripts,
 * styles, forms or frames, and the page's own scripts can't reach the copy.
 */
export function showViewer(style: ViewerStyle): boolean {
  const world = globalThis as World
  if (world.antimonyViewer) {
    world.antimonyViewer.restyle(style)
    return world.antimonyViewer.refresh()
  }
  if (!document.body) return false

  // ---- What to leave out ----
  const NEVER = new Set(
    'script style noscript template link meta title head button input select textarea option datalist progress meter canvas object embed iframe frame frameset svg dialog nav footer aside map area track source param portal fencedframe'.split(
      ' ',
    ),
  )
  const NEVER_ROLES =
    /^(navigation|banner|contentinfo|complementary|search|dialog|alertdialog|menu|menubar|toolbar|tablist|button|tooltip)$/
  const EXTRAS =
    /(^|[\s_-])(comments?|disqus|sidebar|side-bar|related|recommend(ed|ations?)|share|sharing|social|promo|sponsor(ed)?|advert(isement)?s?|ads?|newsletter|subscribe|signup|cookies?|consent|gdpr|breadcrumbs?|popup|modal|overlay|toolbar|pagination|navbox|editsection|noprint|skip-link)($|[\s_-])/i
  const INLINE = /^(inline|contents|ruby)/
  /** The least text of a block that counts as reading matter, not a label or a menu entry. */
  const PROSE = 60

  const tagOf = (element: Element) => element.localName.toLowerCase()
  const kids = (element: Element): Iterable<Node> => {
    if (element.shadowRoot) return element.shadowRoot.childNodes
    if (element instanceof HTMLSlotElement) {
      const assigned = element.assignedNodes({ flatten: true })
      if (assigned.length > 0) return assigned
    }
    return element.childNodes
  }

  const readContent = (): DocumentFragment | null => {
    const styles = new Map<Element, CSSStyleDeclaration>()
    const styleOf = (element: Element) => {
      let found = styles.get(element)
      if (!found) styles.set(element, (found = getComputedStyle(element)))
      return found
    }
    const parents = new Map<Element, Element>()
    const inside = (element: Element, tags: string[]) => {
      for (let at = parents.get(element); at; at = parents.get(at)) {
        if (tags.includes(tagOf(at))) return true
      }
      return false
    }
    /** Not shown, or not part of any page's content. */
    const leftOut = (element: Element) => {
      const tag = tagOf(element)
      if (NEVER.has(tag)) return true
      const role = element.getAttribute('role')
      if (role && NEVER_ROLES.test(role) && tag !== 'a') return true
      // The page's header; one of an article has its title.
      if (tag === 'header' && !inside(element, ['article', 'main'])) return true
      if (tag === 'img' || tag === 'math') return false
      if (element.getAttribute('aria-hidden') === 'true') return true
      const { display, visibility, position, overflow } = styleOf(element)
      if (display === 'none' || visibility === 'hidden') return true
      // Text only screen readers get.
      const html = element as HTMLElement
      return position === 'absolute' && overflow === 'hidden' && html.offsetWidth === 1
    }

    // ---- Where the reading matter is ----
    let extra: (element: Element) => boolean = () => false
    /** The characters of reading matter in each element, links not counted. */
    const measure = () => {
      const total = new Map<Element, number>()
      const walk = (element: Element, block: { size: number }, linked: boolean): number => {
        let sum = 0
        for (const node of kids(element)) {
          if (node instanceof Text) {
            if (!linked) block.size += node.data.replace(/\s+/g, ' ').trim().length
            continue
          }
          if (!(node instanceof Element)) continue
          parents.set(node, element)
          if (leftOut(node) || extra(node)) continue
          const link = linked || tagOf(node) === 'a'
          if (INLINE.test(styleOf(node).display)) sum += walk(node, block, link)
          else {
            const own = { size: 0 }
            const within = walk(node, own, link)
            const size = within + (own.size >= PROSE ? own.size : 0)
            total.set(node, size)
            sum += size
          }
        }
        return sum
      }
      const own = { size: 0 }
      const sum = walk(document.body, own, false)
      total.set(document.body, sum + (own.size >= PROSE ? own.size : 0))
      return total
    }
    const everything = measure()
    const all = everything.get(document.body)!
    // Named like an extra (comments, sharing), unless a good part of the text is in it.
    extra = (element) => {
      const names = `${element.getAttribute('class') ?? ''} ${element.id}`
      return EXTRAS.test(names) && (everything.get(element) ?? 0) <= all * 0.3
    }
    const prose = measure()
    const most = prose.get(document.body)!
    let root: Element = document.body
    if (most >= 400) {
      // The smallest element with most of it: sections of one article stay together.
      for (;;) {
        const next: Element | undefined = [...prose.keys()].find(
          (element) =>
            element !== root &&
            root === blockParent(element) &&
            (prose.get(element) ?? 0) >= most * 0.75,
        )
        if (!next) break
        root = next
      }
      // Its title and lead picture are often next to it.
      for (let at: Element | undefined = root; at; at = parents.get(at)) {
        if (tagOf(at) === 'article') root = at
      }
    } else {
      root = document.querySelector('main, [role="main"]') ?? root
      if (root !== document.body && leftOut(root)) root = document.body
    }
    /** The nearest element around that was measured. */
    function blockParent(element: Element) {
      let at = parents.get(element)
      while (at && !prose.has(at)) at = parents.get(at)
      return at
    }

    // ---- The copy ----
    const KEEP = new Set(
      'p h1 h2 h3 h4 h5 h6 ul ol li dl dt dd blockquote pre code em strong b i u s sub sup small mark abbr cite q kbd samp var time del ins figure figcaption hr br details summary ruby rt rp bdi bdo table caption thead tbody tfoot tr th td'.split(
        ' ',
      ),
    )
    const TABLE = new Set('table caption thead tbody tfoot tr th td'.split(' '))
    const ATTRIBUTES: Record<string, string[]> = {
      ol: ['start', 'reversed', 'type'],
      li: ['value'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan', 'scope'],
      time: ['datetime'],
      abbr: ['title'],
      bdo: ['dir'],
      details: ['open'],
    }
    const here = location.href.split('#')[0]
    /** Ids that links in the page point at. */
    const targets = new Set<string>()
    for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href*="#"]')) {
      const [address, fragment] = link.href.split('#')
      if (address !== here || !fragment) continue
      try {
        targets.add(decodeURIComponent(fragment))
      } catch {
        targets.add(fragment)
      }
    }
    const make = (tag: string) => document.createElement(tag)
    /** A table that shows data, not one that lays out the page. */
    const isData = (table: Element) => {
      if (/^(presentation|none)$/.test(table.getAttribute('role') ?? '')) return false
      if (table.querySelector('table')) return false
      if (table.querySelector('th, caption, thead')) return true
      const rows = [...table.querySelectorAll('tr')]
      return rows.length > 1 && rows.every((row) => row.children.length > 1)
    }
    const picture = (image: HTMLImageElement): Element | null => {
      const later = ['data-src', 'data-original', 'data-lazy-src']
        .map((name) => image.getAttribute(name))
        .find(Boolean)
      let from = image.currentSrc || image.getAttribute('src') || ''
      // A placeholder until the page scrolls there.
      if (later && (!from || from.startsWith('data:'))) from = later
      try {
        const url = new URL(from, document.baseURI)
        if (!from || !['http:', 'https:', 'data:', 'blob:'].includes(url.protocol)) return null
        from = url.href
      } catch {
        return null
      }
      const { width, height } = image.getBoundingClientRect()
      const shown = styleOf(image)
      if (shown.display === 'none' || shown.visibility === 'hidden') return null
      if (image.complete && image.naturalWidth > 0 && image.naturalWidth <= 2) return null
      const copy = make('img') as HTMLImageElement
      copy.src = from
      copy.alt = image.alt
      // Icons, emoji and formulas keep their size in the line; the rest fits the column.
      if (height > 0 && height <= 48) {
        copy.width = Math.round(width)
        copy.height = Math.round(height)
        copy.className = 'small'
      }
      return copy
    }
    const player = (media: HTMLMediaElement): Element | null => {
      const from = media.currentSrc || media.src || media.querySelector('source')?.src || ''
      if (!/^https?:/.test(from)) return null
      const copy = make(tagOf(media)) as HTMLMediaElement
      copy.src = from
      copy.controls = true
      copy.preload = 'none'
      const poster = media instanceof HTMLVideoElement ? media.poster : ''
      if (poster && copy instanceof HTMLVideoElement) copy.poster = poster
      return copy
    }
    const formula = (source: Element): Element => {
      const copy = document.createElementNS('http://www.w3.org/1998/Math/MathML', tagOf(source))
      for (const name of ['display', 'mathvariant', 'stretchy', 'columnalign']) {
        const value = source.getAttribute(name)
        if (value) copy.setAttribute(name, value)
      }
      for (const node of source.childNodes) {
        if (node instanceof Text) copy.append(node.data)
        else if (node instanceof MathMLElement && !tagOf(node).startsWith('annotation')) {
          copy.append(formula(node))
        }
      }
      return copy
    }
    const copyInto = (parent: Node, source: Element, layout: boolean) => {
      for (const node of kids(source)) {
        if (node instanceof Text) parent.appendChild(document.createTextNode(node.data))
        else if (node instanceof Element) copyElement(parent, node, layout)
      }
    }
    /** `layout`: in a table that lays out the page. */
    const copyElement = (parent: Node, source: Element, layout: boolean) => {
      const tag = tagOf(source)
      // Formulas drawn with HTML come with the real one, for screen readers.
      if (/(^|\s)katex(\s|$)/.test(source.getAttribute('class') ?? '') || tag === 'mjx-container') {
        const math = source.querySelector('math')
        if (math) return void parent.appendChild(formula(math))
      }
      if (leftOut(source) || (source !== root && extra(source))) return
      if (tag === 'img') {
        const copy = picture(source as HTMLImageElement)
        if (copy) parent.appendChild(copy)
        return
      }
      if (tag === 'math') return void parent.appendChild(formula(source))
      if (tag === 'video' || tag === 'audio') {
        const copy = player(source as HTMLMediaElement)
        if (copy) parent.appendChild(copy)
        return
      }
      if (tag === 'br' || tag === 'hr') return void parent.appendChild(make(tag))

      const laysOut = tag === 'table' ? !isData(source) : layout && TABLE.has(tag)
      const { display } = styleOf(source)
      const inline = INLINE.test(display)
      // Boxes beside each other stand apart without a space between them.
      const apart =
        laysOut ||
        (!/^(inline|contents)$/.test(display) && !styleOf(source).whiteSpace.startsWith('pre'))
      if (apart) parent.appendChild(document.createTextNode(' '))
      const heading = source.getAttribute('role') === 'heading'
      let copy: HTMLElement | null = null
      if (tag === 'a') {
        const link = source as HTMLAnchorElement
        // The mark beside a heading that links to it.
        const own = link.href.startsWith(`${here}#`)
        if (own && /^[#¶§]?$/.test(link.textContent!.trim())) return
        // A heading that is such a link as a whole is only a heading.
        const title = own && link.closest('h1, h2, h3, h4, h5, h6')
        if (!title && /^(https?|mailto|tel):/.test(link.href)) {
          const made = make('a') as HTMLAnchorElement
          made.href = link.href
          if (link.target === '_blank') made.target = '_blank'
          copy = made
        }
      } else if (KEEP.has(tag) && !laysOut) {
        copy = make(tag)
        for (const name of ATTRIBUTES[tag] ?? []) {
          const value = source.getAttribute(name)
          if (value !== null) copy.setAttribute(name, value)
        }
      } else if (heading) {
        const level = Number(source.getAttribute('aria-level'))
        copy = make(`h${level >= 1 && level <= 6 ? level : 2}`)
      } else if (!inline && !(laysOut && /^t[dh]$/.test(tag))) copy = make('div')
      if (!copy && targets.has(source.id)) copy = make('span')

      if (!copy) {
        copyInto(parent, source, laysOut)
        if (apart) parent.appendChild(document.createTextNode(' '))
        return
      }
      if (targets.has(source.id)) copy.id = source.id
      copyInto(copy, source, laysOut)
      const hasContent =
        copy.textContent!.trim() !== '' || copy.querySelector('img, video, audio, hr, math')
      if (!hasContent && !copy.id) return
      // A box around one other box adds nothing.
      const only = copy.childNodes.length === 1 ? copy.firstChild : null
      if (tag !== 'li' && copy.localName === 'div' && !copy.id && only?.nodeName === 'DIV') {
        parent.appendChild(only)
        return
      }
      if (copy.localName === 'table') {
        // Wide tables scroll sideways by themselves.
        const frame = make('div')
        frame.className = 'table'
        frame.append(copy)
        parent.appendChild(frame)
      } else parent.appendChild(copy)
    }

    const content = document.createDocumentFragment()
    copyInto(content, root, tagOf(root) === 'table' || TABLE.has(tagOf(root)))
    const hasPicture = content.querySelector('img:not(.small), video, audio')
    if (content.textContent!.trim().length < 40 && !hasPicture) return null
    if (most >= 400 && !content.querySelector('h1')) {
      // Not the site's own name in its header.
      const named = [...document.querySelectorAll('h1')].find(
        (heading) => !heading.closest('header, nav, footer, aside') && !leftOut(heading),
      )
      const title = named?.textContent?.trim() || document.title.trim()
      const first = content.querySelector('h2, h3')?.textContent?.trim()
      if (title && !(first && title.startsWith(first))) {
        const heading = make('h1')
        heading.textContent = title.replace(/\s+/g, ' ')
        content.prepend(heading)
      }
    }
    return content
  }

  // ---- The column over the page ----
  const host = document.createElement('div')
  // Inline and important: the page's style sheets can't change it, whatever they select.
  const set = (element: HTMLElement, properties: Record<string, string>) => {
    for (const [name, value] of Object.entries(properties)) {
      element.style.setProperty(name, value, 'important')
    }
  }
  set(host, { all: 'initial' })
  set(host, {
    display: 'block',
    position: 'fixed',
    inset: '0',
    width: '100vw',
    height: '100vh',
    'max-width': 'none',
    'max-height': 'none',
    margin: '0',
    padding: '0',
    border: '0',
    'z-index': '2147483647',
  })
  // The top layer: over whatever the page puts there, whatever its z-index.
  host.setAttribute('popover', 'manual')
  const shadow = host.attachShadow({ mode: 'closed' })
  // A constructed sheet: the page's content security policy may forbid style elements.
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(`
    :host { color-scheme: var(--scheme); }
    main {
      box-sizing: border-box; height: 100%; overflow: auto; outline: none;
      padding: 2.5em max(1.25em, calc((100% - var(--width) * 1ch) / 2)) 5em;
      background: var(--background); color: var(--text);
      font: var(--size)/1.6 var(--font); overflow-wrap: break-word;
    }
    article > :first-child { margin-top: 0; }
    h1, h2, h3, h4, h5, h6 { margin: 1.5em 0 0.5em; line-height: 1.25; }
    h1 { font-size: 1.7em; } h2 { font-size: 1.35em; } h3 { font-size: 1.15em; }
    h4, h5, h6 { font-size: 1em; }
    p, ul, ol, dl, pre, blockquote, figure, .table { margin: 0 0 1em; }
    li > p { margin-bottom: 0.4em; }
    a { color: var(--link); text-decoration: underline; text-underline-offset: 0.15em; }
    :focus-visible { outline: 2px solid var(--link); outline-offset: 2px; }
    main:focus-visible { outline: none; }
    img, video { max-width: 100%; height: auto; }
    img:not(.small), video { display: block; margin: 0.5em 0; }
    img.small { vertical-align: middle; }
    audio { width: 100%; }
    figcaption, small { font-size: 0.85em; }
    blockquote { padding-left: 1em; border-left: 3px solid var(--line); }
    code, pre, kbd, samp {
      font-family: Consolas, Menlo, "DejaVu Sans Mono", monospace; font-size: 0.88em;
    }
    pre { overflow-x: auto; padding: 0.8em 1em; border: 1px solid var(--line); }
    pre code { font-size: 1em; }
    .plain { white-space: pre-wrap; border: 0; padding: 0; }
    .table { overflow-x: auto; }
    table { border-collapse: collapse; font-size: 0.9em; }
    td, th { padding: 0.35em 0.6em; border: 1px solid var(--line); text-align: start; vertical-align: top; }
    hr { margin: 2em 0; border: 0; border-top: 1px solid var(--line); }
    mark { background: var(--line); color: inherit; }
  `)
  shadow.adoptedStyleSheets = [sheet]
  const scroller = document.createElement('main')
  scroller.tabIndex = -1
  const article = document.createElement('article')
  scroller.append(article)
  shadow.append(scroller)
  // The page's address has no part in the shadow root, so its links to its own parts are followed here.
  shadow.addEventListener('click', (event) => {
    const link = (event.target as Element).closest?.('a')
    if (!link?.hash || link.href.split('#')[0] !== location.href.split('#')[0]) return
    let id = link.hash.slice(1)
    try {
      id = decodeURIComponent(id)
    } catch {
      // Not encoded: the id as it is.
    }
    const target = shadow.getElementById(id)
    if (!target) return
    event.preventDefault()
    target.scrollIntoView()
  })

  const restyle = (next: ViewerStyle) => {
    const properties = {
      '--font': next.font,
      '--size': `${next.size}px`,
      '--width': String(next.width),
      '--background': next.background,
      '--text': next.text,
      '--link': next.link,
      '--line': `color-mix(in srgb, ${next.text} 25%, transparent)`,
      '--scheme': next.scheme,
    }
    set(host, properties)
  }

  let shown = false
  let content = ''
  let address = location.pathname + location.search
  /** What the page had, to give it back. */
  let covered: { body: HTMLElement; inert: boolean; overflow: string; priority: string } | null =
    null
  const uncover = () => {
    if (!covered) return
    covered.body.inert = covered.inert
    const { style: page } = document.documentElement
    page.setProperty('overflow', covered.overflow, covered.priority)
    covered = null
  }
  const cover = () => {
    if (covered?.body === document.body) return
    uncover()
    const { style: page } = document.documentElement
    covered = {
      body: document.body,
      inert: document.body.inert,
      overflow: page.getPropertyValue('overflow'),
      priority: page.getPropertyPriority('overflow'),
    }
    document.body.inert = true
    // Its scrollbar would stand beside the column's.
    page.setProperty('overflow', 'hidden', 'important')
  }
  const hide = () => {
    shown = false
    content = ''
    host.remove()
    uncover()
  }
  const refresh = (): boolean => {
    if (!document.body) return false
    const next = readContent()
    if (!next) {
      if (shown) hide()
      return false
    }
    const wrapper = document.createElement('div')
    wrapper.append(next)
    if (document.contentType === 'text/plain') {
      wrapper.querySelector('pre')?.classList.add('plain')
    }
    const html = wrapper.innerHTML
    if (html !== content) {
      content = html
      const top = scroller.scrollTop
      article.replaceChildren(...wrapper.childNodes)
      const now = location.pathname + location.search
      scroller.scrollTop = now === address ? top : 0
      address = now
    }
    article.lang = document.documentElement.lang
    article.dir = getComputedStyle(document.body).direction
    cover()
    if (!shown || !host.isConnected) {
      document.documentElement.append(host)
      host.showPopover?.()
      scroller.focus({ preventScroll: true })
      shown = true
    }
    return true
  }

  // Pages go on loading, and some change pages without loading a document.
  let timer = 0
  let pause = 1000
  const observer = new MutationObserver(() => {
    if (timer === 0) {
      timer = setTimeout(() => {
        timer = 0
        const start = performance.now()
        refresh()
        // A page that takes long to read is read less often.
        pause = Math.max(1000, (performance.now() - start) * 20)
        // Changes made by the refresh itself are not the page's.
        observer.takeRecords()
      }, pause) as unknown as number
    }
  })

  world.antimonyViewer = {
    shadow,
    restyle,
    refresh,
    leave() {
      observer.disconnect()
      clearTimeout(timer)
      hide()
    },
  }
  restyle(style)
  const result = refresh()
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
  })
  return result
}

/** Applies changed settings, if the page is simplified. */
export function restyleViewer(style: ViewerStyle): void {
  ;(globalThis as World).antimonyViewer?.restyle(style)
}

/** Shows the page as it was. */
export function leaveViewer(_args: null): void {
  const world = globalThis as World
  world.antimonyViewer?.leave()
  delete world.antimonyViewer
}

/** The JavaScript source that calls `script` with `args` (JSON only), for executeJavaScript. */
export function scriptSource<A>(script: (args: A) => unknown, args: A): string {
  return `(${script.toString()})(${JSON.stringify(args)})`
}
