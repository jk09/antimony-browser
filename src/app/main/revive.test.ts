import { describe, expect, it, vi } from 'vitest'
import { reviveChromeUi } from './revive'

describe('reviveChromeUi', () => {
  it('reloads a crashed chrome UI, at most three times a minute', () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      let gone = (_event: unknown, _details: { reason: string }) => {}
      const contents = {
        on: (_event: string, listener: typeof gone) => (gone = listener),
        isDestroyed: () => false,
        reload: vi.fn(),
      }
      reviveChromeUi(contents as never)
      const crash = (reason: string) => {
        gone({}, { reason })
        vi.advanceTimersByTime(1)
      }
      crash('clean-exit')
      expect(contents.reload).not.toHaveBeenCalled()
      for (let i = 0; i < 5; i++) crash('crashed')
      expect(contents.reload).toHaveBeenCalledTimes(3)
      vi.advanceTimersByTime(60_000)
      crash('oom')
      expect(contents.reload).toHaveBeenCalledTimes(4)
    } finally {
      vi.useRealTimers()
    }
  })
})
