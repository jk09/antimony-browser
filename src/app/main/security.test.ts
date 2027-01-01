import type { Session } from 'electron'
import { expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: {} }))

const { allowOnlyFullScreen, denyAllPermissions } = await import('./security')

/** What a session with these handlers answers to a page's request and check. */
function answers(harden: (session: Session) => void, permission: string) {
  type Request = (contents: null, permission: string, callback: (ok: boolean) => void) => void
  let request!: Request
  let check!: (contents: null, permission: string) => boolean
  harden({
    setPermissionRequestHandler: (handler: Request) => (request = handler),
    setPermissionCheckHandler: (handler: typeof check) => (check = handler),
  } as unknown as Session)
  const callback = vi.fn()
  request(null, permission, callback)
  return [callback.mock.calls[0]![0], check(null, permission)]
}

it('lets web pages fill the screen and nothing else', () => {
  expect(answers(allowOnlyFullScreen, 'fullscreen')).toEqual([true, false])
  for (const permission of ['media', 'notifications', 'automatic-fullscreen', 'keyboardLock']) {
    expect(answers(allowOnlyFullScreen, permission), permission).toEqual([false, false])
  }
})

it('denies the chrome UI and scripts every permission', () => {
  expect(answers(denyAllPermissions, 'fullscreen')).toEqual([false, false])
})
