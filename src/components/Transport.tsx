import { effectiveTempo, formatTime, MAX_SPEED, MIN_SPEED, SPEED_STEP } from '../lib/format'
import type { PlayerActions, PlayerState } from '../player/usePlayer'
import { Icon, type IconName } from './Icon'
import { MoreMenu } from './MoreMenu'

function Toggle(props: {
  icon: IconName
  label: string
  pressed: boolean
  disabled?: boolean
  /** The main action of the row, drawn to stand out. */
  main?: boolean
  onChange: (pressed: boolean) => void
}) {
  return (
    <button
      type="button"
      className={props.main ? 'toggle toggle-main' : 'toggle'}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      title={props.label}
      onClick={() => props.onChange(!props.pressed)}
    >
      <Icon name={props.icon} />
      <span className="toggle-label">{props.label}</span>
    </button>
  )
}

export interface PlayButton {
  icon: 'play' | 'pause' | 'stop'
  label: string
  disabled: boolean
  /** Play starts a practice take rather than just the song. */
  practice: boolean
}

interface Props {
  state: PlayerState
  actions: PlayerActions
  /** What the Play button does now. */
  play: PlayButton
  onPlay: () => void
  practiceOpen: boolean
  /** True while a practice take is running; the take owns playback until it ends. */
  practiceBusy: boolean
  onTogglePractice: () => void
  fretboardOpen: boolean
  onToggleFretboard: () => void
  fingeringOn: boolean
  onToggleFingering: () => void
  tunerOpen: boolean
  onToggleTuner: () => void
  editorOpen: boolean
  onToggleEditor: () => void
  onPedal: () => void
  /** Choosing bars by tapping: null when off, else the first bar tapped so far. */
  picking: { first: number | null } | null
  /**
   * How the controls are shown: with their names beside the icons, with them
   * under the icons, or the latter with some of the controls in a menu.
   */
  controls: 'full' | 'compact' | 'menu'
}

export function Transport({
  state,
  actions,
  play,
  onPlay,
  practiceOpen,
  practiceBusy,
  onTogglePractice,
  fretboardOpen,
  onToggleFretboard,
  fingeringOn,
  onToggleFingering,
  tunerOpen,
  onToggleTuner,
  editorOpen,
  onToggleEditor,
  onPedal,
  picking,
  controls,
}: Props) {
  const compact = controls !== 'full'
  const ready = state.status === 'ready'
  // Tracks without strings (drums, voices, piano) have no tab, so they are only ever shown in notation.
  const active = state.tracks.find((track) => track.index === state.activeTrack)
  const notationOnly = active !== undefined && (active.percussion || active.tuning.length === 0)
  const playable = ready && state.canPlay && !practiceBusy
  const percent = Math.round(state.speed * 100)

  const loop = (
    <Toggle icon="loop" label="Loop" pressed={state.isLooping} disabled={!ready || practiceBusy} onChange={actions.setLooping} />
  )
  // One place for choosing bars and clearing them, so the row stays short on a phone.
  const select = picking ? (
    <button
      type="button"
      className="toggle"
      aria-pressed={compact ? undefined : true}
      aria-label={compact ? 'Cancel selecting bars' : undefined}
      title="Stop selecting bars"
      disabled={practiceBusy}
      onClick={actions.cancelPicking}
    >
      <Icon name="select" />
      <span className="toggle-label">{compact ? 'Cancel' : 'Selecting…'}</span>
    </button>
  ) : state.hasLoopRange ? (
    <button
      type="button"
      className="toggle"
      title="Clear selection"
      aria-label="Clear selection"
      disabled={practiceBusy}
      onClick={actions.clearLoopRange}
    >
      <Icon name="close" />
      <span className="toggle-label">{compact ? 'Clear' : 'Clear selection'}</span>
    </button>
  ) : (
    <button
      type="button"
      className="toggle"
      title="Select bars: tap the first bar, then the last"
      aria-label="Select bars"
      disabled={!ready || practiceBusy}
      onClick={actions.startPicking}
    >
      <Icon name="select" />
      <span className="toggle-label">{compact ? 'Select' : 'Select bars'}</span>
    </button>
  )
  const leadIn = (
    <button
      type="button"
      className="toggle"
      aria-pressed={state.leadIn}
      disabled={!ready || practiceBusy}
      title="Lead-in: selected bars start one bar early, and that bar is not scored"
      onClick={() => actions.setLeadIn(!state.leadIn)}
    >
      <Icon name="leadIn" />
      <span className="toggle-label">Lead-in</span>
    </button>
  )
  const metronome = (
    <Toggle icon="metronome" label="Metronome" pressed={state.metronome} disabled={!ready} onChange={actions.setMetronome} />
  )
  const countIn = (
    <Toggle icon="countIn" label="Count-in" pressed={state.countIn} disabled={!ready} onChange={actions.setCountIn} />
  )
  const view = (
    <>
      <Toggle
        icon="notation"
        label="Notation"
        pressed={state.showNotation || notationOnly}
        disabled={!ready || practiceBusy || notationOnly}
        onChange={actions.setShowNotation}
      />
      <Toggle icon="fretboard" label="Fretboard" pressed={fretboardOpen} disabled={!ready} onChange={onToggleFretboard} />
      <Toggle icon="fingering" label="Fingering" pressed={fingeringOn} disabled={!ready} onChange={onToggleFingering} />
    </>
  )
  const tools = (
    <>
      <Toggle icon="tuner" label="Tuner" pressed={tunerOpen} disabled={!ready || practiceBusy} onChange={onToggleTuner} />
      <button type="button" className="toggle" title="Foot pedal" disabled={!ready || practiceBusy} onClick={onPedal}>
        <Icon name="pedal" />
        <span className="toggle-label">{controls === 'menu' ? 'Foot pedal' : 'Pedal'}</span>
      </button>
      <Toggle icon="edit" label="Edit" pressed={editorOpen} disabled={!ready || practiceBusy} onChange={onToggleEditor} />
    </>
  )
  const notationOn = state.showNotation && !notationOnly

  return (
    <footer className="transport">
      <div className="transport-row">
        <div className="group">
          <button
            type="button"
            className="play"
            disabled={play.disabled}
            aria-label={play.label}
            title={state.canPlay ? `${play.label} (Space)` : 'Loading sounds…'}
            onClick={onPlay}
          >
            <Icon name={play.icon} size={22} />
            {play.practice && (
              <span className="play-badge">
                <Icon name="mic" size={12} />
              </span>
            )}
          </button>
          <button
            type="button"
            className="icon-button"
            disabled={!playable}
            aria-label="Back to the start"
            title={state.hasLoopRange ? 'Back to the start of the selected bars' : 'Back to the start'}
            onClick={actions.restart}
          >
            <Icon name="toStart" />
          </button>
          {/* Beside Play, because it decides what Play does. */}
          <Toggle
            icon="mic"
            label="Practice"
            main
            pressed={practiceOpen}
            disabled={!ready || !state.canPlay}
            onChange={onTogglePractice}
          />
        </div>

        <div className="seek">
          <span className="time">{formatTime(state.currentTime)}</span>
          <input
            type="range"
            aria-label="Position"
            min={0}
            max={Math.max(1, state.endTick)}
            value={Math.min(state.currentTick, Math.max(1, state.endTick))}
            disabled={!playable || state.endTick <= 0}
            onChange={(event) => actions.seek(Number(event.target.value))}
          />
          <span className="time">{formatTime(state.endTime)}</span>
        </div>

        <div className="group tempo">
          <button
            type="button"
            className="icon-button"
            disabled={!ready || state.speed <= MIN_SPEED}
            aria-label="Slower"
            title="Slower"
            onClick={() => actions.setSpeed(state.speed - SPEED_STEP)}
          >
            <Icon name="minus" />
          </button>
          <input
            type="range"
            aria-label="Tempo"
            min={MIN_SPEED}
            max={MAX_SPEED}
            step={SPEED_STEP}
            value={state.speed}
            disabled={!ready}
            onChange={(event) => actions.setSpeed(Number(event.target.value))}
          />
          <button
            type="button"
            className="icon-button"
            disabled={!ready || state.speed >= MAX_SPEED}
            aria-label="Faster"
            title="Faster"
            onClick={() => actions.setSpeed(state.speed + SPEED_STEP)}
          >
            <Icon name="plus" />
          </button>
          <button
            type="button"
            className="tempo-readout"
            disabled={!ready || state.speed === 1}
            title="Reset to the written tempo"
            onClick={() => actions.setSpeed(1)}
          >
            <span>
              <strong>{ready ? effectiveTempo(state.baseTempo, state.speed) : '–'}</strong> bpm
            </span>
            <span className="tempo-percent">{percent}%</span>
          </button>
        </div>
      </div>

      <div className="transport-row">
        <div className="group toggles">
          {controls === 'menu' ? (
            <div className="toggle-group compact" role="group" aria-label="Playback">
              {loop}
              {select}
              {metronome}
              {countIn}
              <MoreMenu on={[state.leadIn, notationOn, fretboardOpen, fingeringOn, tunerOpen, editorOpen].filter(Boolean).length} busy={state.isPlaying || practiceBusy}>
                {leadIn}
                {view}
                {tools}
              </MoreMenu>
            </div>
          ) : (
            <div className={compact ? 'compact compact-all' : 'full'}>
              <div className="toggle-group" role="group" aria-label="Playback">
                {loop}
                {select}
                {leadIn}
                {metronome}
                {countIn}
              </div>
              <div className="toggle-group" role="group" aria-label="View">
                {view}
              </div>
              <div className="toggle-group" role="group" aria-label="Tools">
                {tools}
              </div>
            </div>
          )}
        </div>
      </div>
    </footer>
  )
}
