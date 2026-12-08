import { MAX_ZOOM, MIN_ZOOM } from '../lib/prefs'
import { zoomIn, zoomOut } from '../player/zoom'
import { Icon } from './Icon'

interface Props {
  zoom: number
  disabled: boolean
  onZoom: (zoom: number) => void
}

/** Makes the tab bigger or smaller, from a corner of it. */
export function ZoomControl({ zoom, disabled, onZoom }: Props) {
  return (
    <div className="zoom" role="group" aria-label="Tab size">
      <button
        type="button"
        className="icon-button"
        aria-label="Smaller tab"
        title="Smaller tab (or Ctrl and the scroll wheel, or a pinch)"
        disabled={disabled || zoom <= MIN_ZOOM}
        onClick={() => onZoom(zoomOut(zoom))}
      >
        <Icon name="minus" size={16} />
      </button>
      <button
        type="button"
        className="zoom-readout"
        aria-label={`Tab at ${Math.round(zoom * 100)}%: back to the usual size`}
        title="Back to the usual size"
        disabled={disabled || zoom === 1}
        onClick={() => onZoom(1)}
      >
        {Math.round(zoom * 100)}%
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="Larger tab"
        title="Larger tab (or Ctrl and the scroll wheel, or a pinch)"
        disabled={disabled || zoom >= MAX_ZOOM}
        onClick={() => onZoom(zoomIn(zoom))}
      >
        <Icon name="plus" size={16} />
      </button>
    </div>
  )
}
