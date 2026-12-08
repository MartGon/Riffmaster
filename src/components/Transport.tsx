import { MAX_SPEED, MIN_SPEED, SPEED_STEP } from '../lib/format'
import { keyLabel, type PedalKeys } from '../lib/pedal'
import { withKeys } from '../lib/shortcuts'
import type { PlayerActions, PlayerState } from '../player/usePlayer'
import { CountInMenu } from './CountInMenu'
import { Icon, type IconName } from './Icon'
import { MoreMenu } from './MoreMenu'
import { Seek } from './Seek'
import { TempoMenu } from './TempoMenu'

function Toggle(props: {
  icon: IconName
  label: string
  pressed: boolean
  disabled?: boolean
  /** The main action of the row, drawn to stand out. */
  main?: boolean
  /** Its key on the keyboard. */
  shortcut?: string
  onChange: (pressed: boolean) => void
}) {
  return (
    <button
      type="button"
      className={props.main ? 'toggle toggle-main' : 'toggle'}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      title={props.shortcut ? `${props.label} (${props.shortcut})` : props.label}
      aria-keyshortcuts={props.shortcut}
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
  chordsOpen: boolean
  onToggleChords: () => void
  fingeringOn: boolean
  onToggleFingering: () => void
  tunerOpen: boolean
  onToggleTuner: () => void
  editorOpen: boolean
  onToggleEditor: () => void
  onPedal: () => void
  /** The foot pedal's keys, which do the same as the buttons. */
  pedalKeys: PedalKeys
  /** Choosing bars by tapping: null when off, else the first bar tapped so far. */
  picking: { first: number | null } | null
  /**
   * How the controls are shown: with their names beside the icons, with them
   * under the icons, or the latter with some of the controls in a menu.
   */
  controls: 'full' | 'compact' | 'menu'
  /** The position is shown elsewhere, as there is no room for it here. */
  seekAbove: boolean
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
  chordsOpen,
  onToggleChords,
  fingeringOn,
  onToggleFingering,
  tunerOpen,
  onToggleTuner,
  editorOpen,
  onToggleEditor,
  onPedal,
  pedalKeys,
  picking,
  controls,
  seekAbove,
}: Props) {
  const compact = controls !== 'full'
  const ready = state.status === 'ready'
  // Tracks without strings (drums, voices, piano) have no tab, so they are only ever shown in notation.
  const active = state.tracks.find((track) => track.index === state.activeTrack)
  const notationOnly = active !== undefined && (active.percussion || active.tuning.length === 0)
  const playable = ready && state.canPlay && !practiceBusy

  const loop = (
    <Toggle icon="loop" label="Loop" shortcut="L" pressed={state.isLooping} disabled={!ready || practiceBusy} onChange={actions.setLooping} />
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
  const metronome = (
    <Toggle icon="metronome" label="Metronome" shortcut="M" pressed={state.metronome} disabled={!ready} onChange={actions.setMetronome} />
  )
  const countIn = <CountInMenu mode={state.countIn} disabled={!ready} busy={state.isPlaying || practiceBusy} onChange={actions.setCountIn} />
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
      <Toggle icon="chords" label="Chords" pressed={chordsOpen} disabled={!ready} onChange={onToggleChords} />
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
            title={state.canPlay ? withKeys(play.label, ['Space', pedalKeys.play && keyLabel(pedalKeys.play)]) : 'Loading sounds…'}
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
            aria-keyshortcuts="Home R"
            title={withKeys(state.hasLoopRange ? 'Back to the start of the selected bars' : 'Back to the start', ['Home', 'R', pedalKeys.restart && keyLabel(pedalKeys.restart)])}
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

        {!seekAbove && <Seek state={state} actions={actions} practiceBusy={practiceBusy} />}

        <div className="group tempo">
          <button
            type="button"
            className="icon-button"
            disabled={!ready || state.speed <= MIN_SPEED}
            aria-label="Slower"
            aria-keyshortcuts="-"
            title="Slower (−)"
            onClick={() => actions.setSpeed(state.speed - SPEED_STEP)}
          >
            <Icon name="minus" />
          </button>
          <input
            type="range"
            aria-label="Tempo"
            title="Tempo. Slower or faster with − or +, the written tempo with 0"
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
            aria-keyshortcuts="+"
            title="Faster (+)"
            onClick={() => actions.setSpeed(state.speed + SPEED_STEP)}
          >
            <Icon name="plus" />
          </button>
          <TempoMenu
            speed={state.speed}
            baseTempo={state.baseTempo}
            ready={ready}
            isLooping={state.isLooping}
            ramp={state.ramp}
            busy={practiceBusy}
            onSpeed={actions.setSpeed}
            onRamp={actions.setRamp}
          />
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
              <MoreMenu on={[notationOn, fretboardOpen, chordsOpen, fingeringOn, tunerOpen, editorOpen].filter(Boolean).length} busy={state.isPlaying || practiceBusy}>
                {view}
                {tools}
              </MoreMenu>
            </div>
          ) : (
            <div className={compact ? 'compact compact-all' : 'full'}>
              <div className="toggle-group" role="group" aria-label="Playback">
                {loop}
                {select}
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
