interface Navigation {
  state(): Promise<{ url: string }>
  onStateChanged(listener: (state: { url: string }) => void): () => void
}

interface Agent {
  onStateChanged(listener: (state: { status: string }) => void): () => void
}

/**
 * Calls `listener` whenever another page is shown (opened, gone back to, another stack), not when
 * the same one reloads by itself. Returns an unsubscribe function.
 */
export function onPageChange(navigation: Navigation, listener: () => void): () => void {
  let shown: string | null = null
  navigation
    .state()
    .then(({ url }) => (shown ??= url))
    .catch((reason: unknown) => console.error(reason))
  return navigation.onStateChanged(({ url }) => {
    const changed = shown !== null && url !== shown
    shown = url
    if (changed) listener()
  })
}

/** Calls `listener` when the assistant or a skill starts to work. Returns an unsubscribe function. */
export function onRunStart(agent: Agent, listener: () => void): () => void {
  let working = false
  return agent.onStateChanged(({ status }) => {
    const started = status !== 'idle' && !working
    working = status !== 'idle'
    if (started) listener()
  })
}

/**
 * For views that cover the page: calls `listener` when the user moves on, by opening another page
 * or by asking for something (a request, `/reload`), whose effect the view would hide.
 */
export function makeWay(api: { navigation: Navigation; agent: Agent }, listener: () => void) {
  const unsubscribe = [onPageChange(api.navigation, listener), onRunStart(api.agent, listener)]
  return () => unsubscribe.forEach((stop) => stop())
}
