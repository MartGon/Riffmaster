import { useRef } from 'react'
import { AUDIO_ACCEPT, lineUpText } from '../recording/describe'
import type { RecordingState } from '../recording/useRecording'

interface Props {
  state: RecordingState
  /** Semitones the song is shifted by; the recording cannot follow. */
  pitch: number
  disabled: boolean
  /** Practice is open: the microphone would hear the recording from the speakers. */
  practising: boolean
  onAdd: (file: File) => void
  onOn: (on: boolean) => void
  onVolume: (volume: number) => void
  onMuteTab: (mute: boolean) => void
  onOpenLineUp: () => void
}

/** The song's own recording, beside the tab's sound: add one, switch it on, its volume and the tab's. */
export function RecordingControls({ state, pitch, disabled, practising, onAdd, onOn, onVolume, onMuteTab, onOpenLineUp }: Props) {
  const picker = useRef<HTMLInputElement>(null)
  const { info, settings, busy } = state
  const input = (
    <input
      ref={picker}
      type="file"
      accept={AUDIO_ACCEPT}
      hidden
      onChange={(event) => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) onAdd(file)
      }}
    />
  )

  if (!info) {
    return (
      <div className="recording-controls">
        <h3>Recording</h3>
        {input}
        <p className="recording-hint">
          {settings
            ? 'Lined up on another device. Add the same file here to play it; it stays on this device.'
            : 'Play along with the band: add an audio file of this song. It is lined up with the tab, follows its speed and loops, and stays on this device.'}
        </p>
        <button type="button" className="button" disabled={disabled || busy !== null} onClick={() => picker.current?.click()}>
          {busy === 'adding' ? 'Reading…' : 'Add a recording'}
        </button>
        {state.error && (
          <p className="recording-error" role="alert">
            {state.error}
          </p>
        )}
      </div>
    )
  }

  const volume = settings?.volume ?? 1
  return (
    <div className="recording-controls">
      <h3>Recording</h3>
      {input}
      <label className="check">
        <input type="checkbox" checked={settings?.on ?? false} disabled={disabled} onChange={(event) => onOn(event.target.checked)} />
        Play the recording
      </label>
      <label className="master-volume">
        <span>Level</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          disabled={disabled}
          aria-label="Recording volume"
          aria-valuetext={`${Math.round(volume * 100)}%`}
          onChange={(event) => onVolume(Number(event.target.value))}
        />
        <span className="volume-value">{Math.round(volume * 100)}%</span>
      </label>
      <label className="check">
        <input type="checkbox" checked={settings?.muteTab ?? false} disabled={disabled} onChange={(event) => onMuteTab(event.target.checked)} />
        Mute the tab's instruments
      </label>
      <p className="recording-hint" role="status">
        {lineUpText(state)}
      </p>
      {pitch !== 0 && settings?.on && <p className="recording-hint">The recording is not retuned with the tab: it plays as recorded.</p>}
      {practising && settings?.on && <p className="recording-hint">Practising, use headphones: from the speakers, the microphone hears the band's guitar too.</p>}
      {state.error && (
        <p className="recording-error" role="alert">
          {state.error}
        </p>
      )}
      <button type="button" className="button" disabled={disabled || busy !== null} onClick={onOpenLineUp}>
        Line up…
      </button>
    </div>
  )
}
