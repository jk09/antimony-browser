export const channels = {
  state: 'update:state',
  run: 'update:run',
  stateChanged: 'update:state-changed',
} as const

/** What the ribbon shows about a newer version of Antimony. */
export type UpdateState =
  /** Nothing to tell: no check yet, none needed, or this copy can't update itself. */
  | { kind: 'none' }
  /** The user asked for a check; these three are never shown for the regular ones. */
  | { kind: 'checking' }
  | { kind: 'current'; version: string }
  | { kind: 'failed' }
  /** `failed`: it was being downloaded, but that failed. */
  | { kind: 'available'; version: string; failed?: true }
  | { kind: 'downloading'; version: string; percent: number }
  /** Downloaded: installed by a restart, or when the browser is closed. */
  | { kind: 'ready'; version: string }

export interface UpdateApi {
  state(): Promise<UpdateState>
  /** Goes on with the update: downloads the newer version or, once it is there, restarts into it. */
  run(): Promise<void>
  onStateChanged(listener: (state: UpdateState) => void): () => void
}
