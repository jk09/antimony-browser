export const channels = {
  search: 'find:search',
  step: 'find:step',
  close: 'find:close',
  open: 'find:open',
  closed: 'find:closed',
  resultChanged: 'find:result-changed',
} as const

/** The longest text searched for. */
export const MAX_TEXT = 1000

export type FindStep = 'next' | 'previous'

export interface FindResult {
  /** How many times the text is in the page. */
  matches: number
  /** Which of them is selected, from 1; 0 with no match. */
  active: number
}

/** Finding text in the page this window shows. */
export interface FindApi {
  /** Marks `text` in the page and selects the first match; '' removes the marks. */
  search(text: string): Promise<void>
  /** Selects the next or previous match of the last searched text, going round at the ends. */
  step(direction: FindStep): Promise<void>
  /** Removes the marks, keeps the selected match selected and gives the page the keyboard. */
  close(): Promise<void>
  /** Ctrl/Cmd+F: the bar should show, with the keyboard in it. Returns an unsubscribe function. */
  onOpen(listener: () => void): () => void
  /** The page was left (another document or tab): the bar should go away. */
  onClosed(listener: () => void): () => void
  onResultChanged(listener: (result: FindResult) => void): () => void
}
