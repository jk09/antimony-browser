/** Whether something typed gives the same result every time, or an answer written by the model. */
export type ResultKind = 'fixed' | 'ai'

export const resultKinds: Record<ResultKind, { label: string; meaning: string }> = {
  fixed: { label: 'Fixed', meaning: 'does the same thing every time' },
  ai: { label: 'AI', meaning: 'the AI model writes the result, which can vary' },
}
