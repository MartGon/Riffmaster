import { type KeyboardEvent, useId, useRef } from 'react'
import { useModal } from '../lib/useModal'
import type { RecordingState } from '../recording/useRecording'
import { AUDIO_ACCEPT, backingText, lineUpText, SEPARATE_COMMAND } from '../recording/describe'

/** How far one press of Earlier or Later moves the recording, in ms. */
const NUDGE_MS = 20

function length(ms: number | null): string {
  if (ms === null) return ''
  const seconds = Math.round(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

interface Props {
  state: RecordingState
  /** Where the tab is now, to tap from there. */
  fromTick: number
  /** The bar it is in, counted from 1, for saying so. */
  fromBar: number
  onLineUp: () => void
  /** Makes the recording heard earlier by `ms` (later when negative). */
  onNudge: (ms: number) => void
  onStartTapping: (fromTick: number) => void
  onTap: () => void
  onStopTapping: (keep: boolean) => void
  onReplace: (file: File) => void
  onRemove: () => void
  onAddBacking: (file: File) => void
  onRemoveBacking: () => void
  onClose: () => void
}

/** Lining a song's recording up with the tab: by the app, by moving it, or by tapping the bars. */
export function RecordingDialog(props: Props) {
  const { state, fromTick, fromBar, onLineUp, onNudge, onStartTapping, onTap, onStopTapping, onReplace, onRemove, onAddBacking, onRemoveBacking, onClose } = props
  const dialog = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const backingPicker = useRef<HTMLInputElement>(null)
  const id = useId()
  useModal(dialog)
  const { info, tapping, busy } = state
  const working = busy !== null

  const onKeyDown = (event: KeyboardEvent) => {
    if (!tapping || event.code !== 'Space') return
    // Space taps here; it must not press a button or reach the player.
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) onTap()
  }

  return (
    <dialog
      ref={dialog}
      className="dialog recording-dialog"
      aria-labelledby={`${id}-title`}
      onKeyDown={onKeyDown}
      onCancel={(event) => {
        event.preventDefault()
        if (tapping) onStopTapping(false)
        else if (!working) onClose()
      }}
    >
      <h2 id={`${id}-title`}>Line up the recording</h2>
      {info && (
        <p className="dialog-intro">
          {info.name}
          {state.durationMs !== null && ` · ${length(state.durationMs)}`}
        </p>
      )}

      {tapping ? (
        <section className="tapping" aria-live="polite">
          <p>Tap on the first beat of each bar as you hear it. Space taps too.</p>
          {/* Focused, so Space reaches the dialog: the button that started tapping is gone. */}
          {/* oxlint-disable-next-line jsx-a11y/no-autofocus */}
          <button type="button" className="button primary tap-button" autoFocus onClick={onTap}>
            Tap: bar {tapping.bar + 1}
          </button>
          <p className="recording-hint">
            {tapping.taps.length === 0 ? 'The recording starts a little before the bar.' : `${tapping.taps.length} ${tapping.taps.length === 1 ? 'bar' : 'bars'} tapped.`}
          </p>
          <div className="dialog-buttons">
            <button type="button" className="button" onClick={() => onStopTapping(false)}>
              Cancel
            </button>
            <button type="button" className="button primary" disabled={tapping.taps.length === 0} onClick={() => onStopTapping(true)}>
              Keep the taps
            </button>
          </div>
        </section>
      ) : (
        <>
          <section>
            <p className="recording-hint" role="status">
              {lineUpText(state)}
            </p>
            <div className="backup-action">
              <button type="button" className="button" disabled={working} onClick={onLineUp}>
                {busy === 'aligning' ? 'Lining up…' : 'Line up again'}
              </button>
            </div>
          </section>

          <section>
            <h3>Heard too early or too late?</h3>
            <p className="dialog-intro">Moves the whole recording against the tab.</p>
            <div className="backup-action">
              <button type="button" className="button" disabled={working} onClick={() => onNudge(NUDGE_MS)}>
                {NUDGE_MS} ms earlier
              </button>
              <button type="button" className="button" disabled={working} onClick={() => onNudge(-NUDGE_MS)}>
                {NUDGE_MS} ms later
              </button>
            </div>
          </section>

          <section>
            <h3>Tap the bars</h3>
            <p className="dialog-intro">
              Where the recording drifts from the tab, play it from there and tap the first beat of each bar. The taps take the
              place of the line-up for those bars.
            </p>
            <div className="backup-action">
              <button type="button" className="button" disabled={working} onClick={() => onStartTapping(fromTick)}>
                Tap from bar {fromBar}
              </button>
            </div>
          </section>

          <section>
            <h3>Without guitar</h3>
            <input
              ref={backingPicker}
              aria-label="Version without guitar"
              type="file"
              accept={AUDIO_ACCEPT}
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) onAddBacking(file)
              }}
            />
            {state.backing ? (
              <p className="dialog-intro">
                {state.backing.name} · {backingText(state.backing)}
              </p>
            ) : (
              <p className="dialog-intro">
                The same recording with the guitar taken out, to play the part yourself over the band. It follows this line-up. On a
                computer with RiffMaster's source, <code>{SEPARATE_COMMAND}</code> makes one.
              </p>
            )}
            <div className="backup-action">
              <button type="button" className="button" disabled={working} onClick={() => backingPicker.current?.click()}>
                {busy === 'backing' ? 'Reading…' : state.backing ? 'Another file…' : 'Add a version without guitar…'}
              </button>
              {state.backing && (
                <button type="button" className="button" disabled={working} onClick={onRemoveBacking}>
                  Remove it
                </button>
              )}
            </div>
          </section>

          {state.error && (
            <p className="dialog-error" role="alert">
              {state.error}
            </p>
          )}
          <input
            ref={picker}
            aria-label="Recording"
            type="file"
            accept={AUDIO_ACCEPT}
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) onReplace(file)
            }}
          />
          <div className="dialog-buttons">
            <button
              type="button"
              className="button"
              disabled={working}
              onClick={() => {
                const also = state.backing ? ', and its version without guitar,' : ''
                if (window.confirm(`Remove the recording${also} from this device? How it is lined up goes with it.`)) onRemove()
              }}
            >
              Remove
            </button>
            <button type="button" className="button" disabled={working} onClick={() => picker.current?.click()}>
              Another recording…
            </button>
            <button type="button" className="button primary" disabled={working} onClick={onClose}>
              Done
            </button>
          </div>
        </>
      )}
    </dialog>
  )
}
