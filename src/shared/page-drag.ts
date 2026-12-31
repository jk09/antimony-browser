/** A page on its way from a list of pages, or from a web page's link, into the prompt. */
export interface DraggedPage {
  url: string
  title: string
}

const PAGE_TYPE = 'application/x-antimony-page'

export const isWebAddress = (url: string) => /^https?:\/\//i.test(url)

/** Puts a page in a drag that starts on it. */
export function dragPage(data: DataTransfer, { url, title }: DraggedPage): void {
  data.effectAllowed = 'copy'
  data.setData(PAGE_TYPE, JSON.stringify({ url, title }))
  data.setData('text/plain', url)
}

/** What a drag holds that the prompt takes: known while it is still over it. */
export const holdsContext = (data: DataTransfer) =>
  [PAGE_TYPE, 'Files', 'text/uri-list'].some((type) => data.types.includes(type))

/** The web page a drop holds: one of Antimony's own lists, or a link; null for anything else. */
export function droppedPage(data: DataTransfer): DraggedPage | null {
  const own = data.getData(PAGE_TYPE)
  if (own) {
    try {
      // Any page can name its drag like this, so it is checked like a link.
      const { url, title } = JSON.parse(own) as Partial<DraggedPage>
      if (typeof url === 'string' && isWebAddress(url)) {
        return { url, title: typeof title === 'string' ? title : '' }
      }
    } catch {
      // Not ours.
    }
    return null
  }
  const link = data
    .getData('text/uri-list')
    .split(/\r?\n/)
    .find((line) => line !== '' && !line.startsWith('#'))
  return link && isWebAddress(link) ? { url: link, title: '' } : null
}
