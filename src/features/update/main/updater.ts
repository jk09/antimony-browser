import type { UpdateState } from '../ipc'

/** Finds, downloads and installs newer versions; electron-updater in the installed browser. */
export interface Engine {
  /** The newest version if it is newer than this one, else null. */
  check(): Promise<string | null>
  /** Downloads what `check` found. */
  download(onPercent: (percent: number) => void): Promise<void>
  /** Closes the browser, installs what was downloaded and opens it again. */
  install(): void
}

/** How long the answer to the user's own check stays when there is nothing to do about it. */
export const ANSWER_MS = 10_000

export function createUpdater(engine: Engine, version: string, publish: (s: UpdateState) => void) {
  let state: UpdateState = { kind: 'none' }
  let checking: Promise<string | null> | null = null
  let downloading: Promise<void> | null = null
  let answer: ReturnType<typeof setTimeout> | undefined

  const set = (next: UpdateState) => {
    clearTimeout(answer)
    state = next
    publish(state)
    if (next.kind === 'current' || next.kind === 'failed') {
      answer = setTimeout(() => set({ kind: 'none' }), ANSWER_MS)
    }
  }

  /**
   * Looks for a newer version and returns it. Unless the user `asked`, only finding one shows. Rejects
   * when it can't tell.
   */
  const check = async (asked: boolean): Promise<string | null> => {
    // What was found is being fetched or is there already.
    if (state.kind === 'downloading' || state.kind === 'ready') return state.version
    if (asked && state.kind !== 'available') set({ kind: 'checking' })
    try {
      checking ??= engine.check().finally(() => (checking = null))
      const found = await checking
      // A download may have begun meanwhile.
      const now = state as UpdateState
      if (now.kind === 'downloading' || now.kind === 'ready') return now.version
      if (found) {
        if (now.kind !== 'available' || now.version !== found) {
          set({ kind: 'available', version: found })
        }
      } else if (asked) set({ kind: 'current', version })
      else if (now.kind === 'available') set({ kind: 'none' })
      return found
    } catch (error) {
      if (state.kind === 'checking') set({ kind: 'failed' })
      throw error
    }
  }

  const download = (wanted: string): Promise<void> => {
    downloading ??= (async () => {
      set({ kind: 'downloading', version: wanted, percent: 0 })
      try {
        await engine.download((value) => {
          const percent = Math.min(100, Math.max(0, Math.floor(value)))
          if (state.kind === 'downloading' && state.percent !== percent) {
            set({ kind: 'downloading', version: wanted, percent })
          }
        })
        set({ kind: 'ready', version: wanted })
      } catch (error) {
        set({ kind: 'available', version: wanted, failed: true })
        throw error
      } finally {
        downloading = null
      }
    })()
    return downloading
  }

  return {
    state: () => state,
    check,
    /**
     * Updates as far as it goes without closing the browser under the user: checks and downloads, or
     * restarts if that is done. Returns what happened, in a sentence.
     */
    async update(): Promise<string> {
      if (state.kind === 'ready') {
        engine.install()
        return `Restarting to install Antimony ${state.version}.`
      }
      // The engine downloads what it found last, which a check just before keeps current.
      const found = await check(true).catch((error: unknown) => {
        throw new Error('Couldn’t check for updates. Is the computer online?', { cause: error })
      })
      if (!found) return `Antimony ${version} is the newest version.`
      if ((state as UpdateState).kind !== 'ready') {
        await download(found).catch((error: unknown) => {
          throw new Error(`Couldn’t download Antimony ${found}. Try again later.`, { cause: error })
        })
      }
      return `Antimony ${found} is downloaded. Press “Restart to update” at the top right of the window, or it is installed when you close Antimony.`
    },
  }
}
