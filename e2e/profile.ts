import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** The height of the menu bar over the page (macOS has its own). */
export const MENU_BAR = process.platform === 'darwin' ? 0 : 28

/**
 * A fresh user data directory without a home page, so the tests never reach the default one
 * (bing.com) and start without a stack. The welcome page counts as seen unless `welcome` is set,
 * so it doesn't cover the page area in tests about something else. With a `home` page the app starts
 * with a tab open at it, as it does for users.
 */
export function newProfile({
  welcome = false,
  home = null,
}: { welcome?: boolean; home?: string | null } = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'antimony-e2e-'))
  writeFileSync(
    join(dir, 'stacks.json'),
    JSON.stringify({ version: 2, current: null, stacks: [], home }),
  )
  if (!welcome) writeFileSync(join(dir, 'welcome.json'), JSON.stringify({ done: true }))
  return dir
}
