import { MAX_VOLUME } from '../lib/prefs'
import { type Instrument, INSTRUMENT_NAMES } from '../player/instrument'
import { Icon, type IconName } from './Icon'
import type { PlayerActions, TrackInfo } from '../player/usePlayer'
import { GM_SOUNDS, SOUND_GROUPS, type TrackSounds } from '../player/sounds'

const ICONS: Record<Instrument, IconName> = {
  guitar: 'guitar',
  bass: 'bass',
  drums: 'drum',
  keys: 'keys',
  voice: 'voice',
  synth: 'synth',
  strings: 'strings',
  brass: 'brass',
  wind: 'wind',
  other: 'notation',
}

interface Props {
  tracks: TrackInfo[]
  activeTrack: number
  actions: PlayerActions
  /** True during a practice take, which is tied to the track it started on. */
  locked?: boolean
  /** Show a volume slider and a choice of sound under each track. */
  volumes: boolean
  /** Sounds chosen in place of the file's, by track index. */
  sounds: TrackSounds
  onPick?: () => void
}

export function TrackList({ tracks, activeTrack, actions, locked = false, volumes, sounds, onPick }: Props) {
  return (
    <ul className="tracks">
      {tracks.map((track) => {
        const sound = sounds[track.index]
        return (
          <li key={track.index} className={track.index === activeTrack ? 'track active' : 'track'}>
            <button
              type="button"
              className="track-name"
              title={track.name}
              aria-current={track.index === activeTrack}
              disabled={locked && track.index !== activeTrack}
              onClick={() => {
                actions.showTrack(track.index)
                onPick?.()
              }}
            >
              <span className="track-icon" title={INSTRUMENT_NAMES[track.instrument]}>
                <Icon name={ICONS[track.instrument]} size={18} />
              </span>
              <span className="track-text">
                <span className="track-title">{track.label}</span>
                {track.detail && <span className="track-detail">{track.detail}</span>}
                {!volumes && track.volume !== 1 && <span className="track-detail">Volume {Math.round(track.volume * 100)}%</span>}
                {!volumes && sound !== undefined && <span className="track-detail">Sound: {GM_SOUNDS[sound]}</span>}
              </span>
            </button>
            <button
              type="button"
              className="chip"
              aria-pressed={track.muted}
              aria-label={`Mute ${track.name}`}
              title="Mute"
              onClick={() => actions.setTrackMuted(track.index, !track.muted)}
            >
              M
            </button>
            <button
              type="button"
              className="chip"
              aria-pressed={track.solo}
              aria-label={`Solo ${track.name}`}
              title="Solo"
              onClick={() => actions.setTrackSolo(track.index, !track.solo)}
            >
              S
            </button>
            {volumes && (
              <label className="track-volume" title={`Volume ${Math.round(track.volume * 100)}%`}>
                <input
                  type="range"
                  min={0}
                  max={MAX_VOLUME}
                  step={0.05}
                  value={track.volume}
                  aria-label={`Volume of ${track.name}`}
                  aria-valuetext={`${Math.round(track.volume * 100)}%`}
                  onChange={(event) => actions.setTrackVolume(track.index, Number(event.target.value))}
                  onDoubleClick={() => actions.setTrackVolume(track.index, 1)}
                />
                <span className="volume-value">{Math.round(track.volume * 100)}%</span>
              </label>
            )}
            {volumes && !track.percussion && (
              <label className="track-sound" title="The sound this track plays with. The tab is unchanged.">
                Sound
                <select
                  value={sound ?? -1}
                  aria-label={`Sound of ${track.name}`}
                  onChange={(event) => {
                    const value = Number(event.target.value)
                    actions.setTrackSound(track.index, value < 0 ? null : value)
                  }}
                >
                  <option value={-1}>As written: {GM_SOUNDS[track.writtenSound] ?? `program ${track.writtenSound}`}</option>
                  {SOUND_GROUPS.map((group) => (
                    <optgroup key={group.name} label={group.name}>
                      {GM_SOUNDS.slice(group.first, group.first + 8).map((name, i) => (
                        <option key={name} value={group.first + i}>
                          {name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
            )}
          </li>
        )
      })}
    </ul>
  )
}
