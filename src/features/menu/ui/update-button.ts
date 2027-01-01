import type { UpdateState } from '../../update/ipc'

/** The ribbon's button for a newer version of the browser; null when there is nothing to tell. */
export function updateButton(
  state: UpdateState | null,
): { label: string; text: string; note?: string; active?: boolean; disabled?: boolean } | null {
  switch (state?.kind) {
    case 'checking':
      return { label: 'Checking for updates', text: 'Checking for updates…', disabled: true }
    case 'current':
      return {
        label: `Antimony ${state.version} is the newest version`,
        text: 'Antimony is up to date',
        disabled: true,
      }
    case 'failed':
      return {
        label: 'Couldn’t check for updates, try again',
        text: 'Couldn’t check for updates',
      }
    case 'available':
      return {
        label: `Update to Antimony ${state.version}`,
        text: state.failed ? 'Download failed, try again' : `Update to ${state.version}`,
        note: state.failed
          ? 'the download failed, try again'
          : 'downloads it, then asks for a restart',
        active: true,
      }
    case 'downloading':
      return {
        label: `Downloading Antimony ${state.version}, ${state.percent}%`,
        text: `Downloading ${state.percent}%`,
        active: true,
        disabled: true,
      }
    case 'ready':
      return {
        label: `Restart to update to Antimony ${state.version}`,
        text: 'Restart to update',
        note: 'your tabs come back',
        active: true,
      }
    default:
      return null
  }
}
