import { VIEWER_SHORTCUT } from '../shared/key'
import { useViewer } from './useViewer'

/** Turns the viewer on and off; beside the page's title in the assistant panel. */
export function ViewerButton() {
  const mode = useViewer()?.mode ?? 'none'
  if (mode === 'none') return null
  const on = mode !== 'off'
  return (
    <button
      type="button"
      className="viewer-button"
      aria-label="Viewer mode"
      aria-pressed={on}
      title={`${on ? 'Show the page as it is' : 'Show the page simplified'} (${VIEWER_SHORTCUT})`}
      onClick={() => {
        window.antimony.viewer.toggle().catch((reason: unknown) => console.error(reason))
      }}
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
        <path
          d="M2.5 3.5h11M2.5 6.5h11M2.5 9.5h11M2.5 12.5h6"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    </button>
  )
}
