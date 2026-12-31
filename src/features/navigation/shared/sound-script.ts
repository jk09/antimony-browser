/**
 * What the page's players do: `sounding` when one plays with its sound on, `playing` when they only
 * play silently (muted, or without a sound track), else `idle`. Self-contained: it is sent as source.
 */
export function playersState(_args: Record<string, never>): 'sounding' | 'playing' | 'idle' {
  const players: HTMLMediaElement[] = []
  const collect = (root: Document | ShadowRoot) => {
    players.push(...root.querySelectorAll<HTMLMediaElement>('video, audio'))
    // Players are often custom elements.
    for (const element of root.querySelectorAll('*')) {
      if (element.shadowRoot) collect(element.shadowRoot)
    }
  }
  collect(document)
  const playing = players.filter((player) => !player.paused && !player.ended)
  const sounding = playing.some((player) => {
    const decoded = (player as { webkitAudioDecodedByteCount?: number }).webkitAudioDecodedByteCount
    return !player.muted && player.volume > 0 && player.readyState > 2 && (decoded ?? 0) > 0
  })
  return sounding ? 'sounding' : playing.length > 0 ? 'playing' : 'idle'
}
