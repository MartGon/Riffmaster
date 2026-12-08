import { formatTime } from '../lib/format'
import type { PlayerActions, PlayerState } from '../player/usePlayer'

interface Props {
  state: PlayerState
  actions: PlayerActions
  /** True while a practice take is running; the take owns playback until it ends. */
  practiceBusy: boolean
}

/** The position in the song, between the time played and its length. */
export function Seek({ state, actions, practiceBusy }: Props) {
  const playable = state.status === 'ready' && state.canPlay && !practiceBusy
  return (
    <div className="seek">
      <span className="time">{formatTime(state.currentTime)}</span>
      <input
        type="range"
        aria-label="Position"
        title="Position. A bar back or on with ← or →, a section with Shift ← or Shift →"
        min={0}
        max={Math.max(1, state.endTick)}
        value={Math.min(state.currentTick, Math.max(1, state.endTick))}
        disabled={!playable || state.endTick <= 0}
        onChange={(event) => actions.seek(Number(event.target.value))}
      />
      <span className="time">{formatTime(state.endTime)}</span>
    </div>
  )
}
