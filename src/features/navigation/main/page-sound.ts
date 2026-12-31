import type { WebContents } from 'electron'
import { scriptSource } from '../shared/icon-scripts'
import { playersState } from '../shared/sound-script'

/** Isolated world for the script: the page neither sees nor changes it. */
const WORLD_ID = 1008
/** A player says nothing when its own sound is turned on or off, so it is looked at this often. */
const CHECK_MS = 1500

/**
 * Follows whether a page plays sound: what Chromium hears, or a player of the page (not of a frame
 * in it) that plays with its sound on. Chromium alone seems to have missed a playing video on Windows. The players are
 * looked at only while one plays. `onChange` gets every change.
 */
export function followSound(contents: WebContents, onChange: (audible: boolean) => void) {
  let sounding = false
  let page = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const audible = () => !contents.isDestroyed() && (sounding || contents.isCurrentlyAudible())
  let told = false
  const tell = () => {
    if (audible() === told) return
    told = !told
    onChange(told)
  }
  const check = () => {
    clearTimeout(timer)
    if (contents.isDestroyed()) return
    const asked = page
    const code = scriptSource(playersState, {})
    contents.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code }]).then(
      (state: unknown) => {
        if (page !== asked || contents.isDestroyed()) return
        sounding = state === 'sounding'
        tell()
        clearTimeout(timer)
        if (sounding || state === 'playing') timer = setTimeout(check, CHECK_MS)
      },
      // The page went away meanwhile.
      () => {},
    )
  }
  const gone = () => {
    page++
    clearTimeout(timer)
    sounding = false
    tell()
  }
  contents.on('media-started-playing', check)
  contents.on('media-paused', check)
  contents.on('audio-state-changed', tell)
  contents.once('destroyed', () => clearTimeout(timer))
  return { audible, /** Another page commits, or this one crashed. */ gone }
}
