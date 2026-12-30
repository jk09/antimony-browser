import {
  backgrounds,
  defaultSettings,
  fonts,
  SIZE,
  WIDTH,
  type FontId,
  type ViewerSettings,
} from '../ipc'
import { VIEWER_SHORTCUT } from '../shared/key'
import { useViewer } from './useViewer'

const report = (reason: unknown) => console.error(reason)

/**
 * The bar under the page while it is simplified: its font, text size, background and column width.
 * Under, not over: the page view covers whatever is drawn over it (as find's bar).
 */
export function ViewerBar() {
  const api = window.antimony.viewer
  const state = useViewer()
  if (!state || state.mode === 'none' || state.mode === 'off') return null
  const { font, size, background, width } = state.settings
  const update = (change: Partial<ViewerSettings>) => void api.update(change).catch(report)
  const preset = backgrounds.some(({ color }) => color === background)
  const isDefault = Object.entries(defaultSettings).every(
    ([name, value]) => state.settings[name as keyof ViewerSettings] === value,
  )
  return (
    <section className="viewer-bar" aria-label="Viewer settings">
      <span className="viewer-status" role="status">
        {state.mode === 'empty' && 'Nothing to simplify on this page, so it is shown as it is.'}
      </span>
      <label>
        Font
        <select
          value={font}
          style={{ fontFamily: fonts.find(({ id }) => id === font)?.css }}
          onChange={(event) => update({ font: event.target.value as FontId })}
        >
          {fonts.map(({ id, label, css }) => (
            <option key={id} value={id} style={{ fontFamily: css }}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div className="viewer-size" role="group" aria-label="Text size">
        <button
          type="button"
          aria-label="Smaller text"
          title="Smaller text"
          disabled={size <= SIZE.min}
          onClick={() => update({ size: size - SIZE.step })}
        >
          A−
        </button>
        <span className="viewer-size-value">{size}</span>
        <button
          type="button"
          aria-label="Larger text"
          title="Larger text"
          disabled={size >= SIZE.max}
          onClick={() => update({ size: size + SIZE.step })}
        >
          A+
        </button>
      </div>
      <div className="viewer-backgrounds" role="group" aria-label="Background">
        {backgrounds.map(({ label, color }) => (
          <button
            key={color}
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={color === background}
            style={{ background: color }}
            onClick={() => update({ background: color })}
          />
        ))}
        <input
          type="color"
          aria-label="Other background colour"
          title="Other colour…"
          className={preset ? undefined : 'chosen'}
          value={background}
          onChange={(event) => update({ background: event.target.value })}
        />
      </div>
      <label>
        Width
        <input
          type="range"
          aria-valuetext={`${width} characters`}
          title={`Column width: ${width} characters`}
          min={WIDTH.min}
          max={WIDTH.max}
          step={WIDTH.step}
          value={width}
          onChange={(event) => update({ width: Number(event.target.value) })}
        />
      </label>
      <button type="button" disabled={isDefault} onClick={() => update(defaultSettings)}>
        Reset
      </button>
      <button
        type="button"
        className="viewer-close"
        title={`Show the page as it is (${VIEWER_SHORTCUT})`}
        onClick={() => void api.toggle().catch(report)}
      >
        Exit
      </button>
    </section>
  )
}
