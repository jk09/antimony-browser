import type { WebContents } from 'electron'
import { filledState, scriptSource } from '../shared/page-scripts'

/** Isolated world for the password scripts: neither the page nor the assistant's scripts see it. */
const WORLD_ID = 1004

export function runInPage<A, R>(
  contents: WebContents,
  script: (args: A) => R,
  args: A,
): Promise<R> {
  return contents.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code: scriptSource(script, args) }])
}

/** Pages Antimony filled since they were created; the others are never asked. */
const touched = new WeakSet<WebContents>()

export function markFilled(contents: WebContents): void {
  touched.add(contents)
}

/**
 * Whether the page still holds a password Antimony filled, and whether it displays one as text.
 * If the page can't be asked, the answer is yes to both.
 */
export async function filledPassword(
  contents: WebContents,
): Promise<{ held: boolean; shown: boolean }> {
  if (!touched.has(contents)) return { held: false, shown: false }
  try {
    const state = await runInPage(contents, filledState, null)
    return { held: state.held === true, shown: state.shown === true }
  } catch {
    return { held: true, shown: true }
  }
}
