import { type FocusEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { SongProgress } from '../practice/progress'
import { takeTime as when } from '../lib/format'
import type { ListenMix, ListenState } from '../practice/useListenBack'
import type { TakeRecord } from '../library/types'
import { type ListenFor, TIMING_LEEWAYS, type TimingLeeway } from '../practice/matching'
import { type MistakePassage, mistakePassages, passageName } from '../practice/history'
import { noteName } from '../tuner/tuning'
import { DELAY_SOURCE_TEXT, type TakeDetails } from '../practice/takeReport'
import { timingHabits } from '../practice/tendencies'
import { TRAINER_STEPS, TRAINER_THRESHOLDS } from '../practice/trainer'
import type { PracticeWay } from '../practice/deviceSettings'
import type { PracticeActions, PracticeResult, PracticeState } from '../practice/usePractice'
import { Shape } from './GradeShape'
import { HistoryView } from './HistoryView'
import { Icon, type IconName } from './Icon'
import { TakeReportDialog } from './TakeReportDialog'

const percent = (share: number) => `${Math.round(share * 100)}%`

/** What a passage list says on a button's tooltip. */
const mistakesTitle = (passages: MistakePassage[]) =>
  `Repeats ${passages.map((passage) => `${passageName(passage)} from ${percent(passage.speed)}`).join(', ')} with the speed trainer, up to the written tempo`

function Results({
  result,
  habit,
  mistakes,
  onClear,
  onSave,
  onReport,
  onMistakes,
}: {
  result: PracticeResult
  /** The clearest timing habit in the latest takes, in words. */
  habit?: string
  /** The bars that keep going wrong, to practise. */
  mistakes: MistakePassage[]
  onClear: () => void
  /** Saves the take's recording for troubleshooting; absent when there is none. */
  onSave?: () => void
  /** Opens the note-by-note report of the take; absent when there is none. */
  onReport?: () => void
  onMistakes: () => void
}) {
  const { summary } = result
  return (
    <div className="practice-results" role="status">
      <div className="practice-score">
        <strong>{percent(summary.accuracy)}</strong>
        <span>
          {summary.hit} of {summary.scored} {result.rhythm ? 'beats' : 'notes'}
          {result.rhythm && <span className="practice-rhythm-mark">Timing only</span>}
        </span>
      </div>
      <ul className="practice-breakdown">
        <li>
          <Shape mark="onTime" />
          {summary.onTime} on time
        </li>
        <li>
          <Shape mark="early" />
          {summary.early} early
        </li>
        <li>
          <Shape mark="late" />
          {summary.late} late
        </li>
        <li>
          <Shape mark="missed" />
          {summary.missed} missed
        </li>
      </ul>
      {summary.hit === 0 && (
        <p className="practice-detail">
          {summary.extraNotes === 0 ? 'Nothing was heard: check the input in Settings.' : 'Notes were heard, but none matched: check the tuning and the track.'}
        </p>
      )}
      {habit && <p className="practice-detail practice-habit">In your recent takes: {habit}</p>}
      <details className="practice-more">
        <summary>Details</summary>
        <p className="practice-detail">
          {summary.typicalOffsetMs !== null && (
            <>Typically {Math.round(summary.typicalOffsetMs)} ms from the beat. </>
          )}
          {result.latencySource === 'measured' &&
            summary.biasMs !== null &&
            Math.abs(summary.biasMs) >= 15 && (
              <>
                Overall you played about {Math.abs(Math.round(summary.biasMs))} ms{' '}
                {summary.biasMs > 0 ? 'behind' : 'ahead of'} the beat.{' '}
              </>
            )}
          Delay used: {result.latencyMs} ms ({DELAY_SOURCE_TEXT[result.latencySource]}).
          {summary.unscored > 0 && <> {summary.unscored} chords were not scored.</>}
        </p>
        {onSave && (
          <button
            type="button"
            className="toggle"
            onClick={onSave}
            title="Downloads the recording of this take with what the app heard, to find out why notes were missed"
          >
            Save take
          </button>
        )}
      </details>
      <div className="practice-after">
        {mistakes.length > 0 && (
          <button type="button" className="toggle" title={mistakesTitle(mistakes)} onClick={onMistakes}>
            <Icon name="up" />
            Practise my mistakes
          </button>
        )}
        {onReport && (
          <button type="button" className="toggle" onClick={onReport}>
            Take report
          </button>
        )}
        <button type="button" className="toggle" aria-label="Clear results" title="Clear results" onClick={onClear}>
          <Icon name="close" />
          <span className="practice-label">Clear results</span>
        </button>
      </div>
    </div>
  )
}

/** `short` is for phones, which have no room for the whole label. */
const WAYS: { way: PracticeWay; label: string; short: string; icon: IconName; about: string }[] = [
  { way: 'score', label: 'Play along', short: 'Play along', icon: 'mic', about: 'Play starts the song, and every note you play is scored' },
  { way: 'trainer', label: 'Speed trainer', short: 'Trainer', icon: 'up', about: 'Play repeats the selected bars, faster each time you play them well' },
  { way: 'wait', label: 'Wait mode', short: 'Wait', icon: 'wait', about: 'The tab holds at each note until you play it, with no tempo to keep up with' },
]

/** Said only when it takes a while, as it does when the browser asks for permission. */
function MicWait() {
  const [long, setLong] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setLong(true), 1000)
    return () => window.clearTimeout(timer)
  }, [])
  return (
    <span className="practice-message" role="status">
      {long && 'Waiting for the microphone…'}
    </span>
  )
}

interface Props {
  state: PracticeState
  actions: PracticeActions
  /** Playback speed factor, to tell whether the trainer has anywhere to go. */
  speed: number
  /** The shown track is drums, which practice cannot listen for. */
  drums: boolean
  /** Practice takes of the shown track, oldest first. */
  takes: TakeRecord[]
  progress: SongProgress | null
  /** Takes that can be listened to, and the one being listened to. */
  recorded: Set<string>
  listening: ListenState
  onListen: (take: TakeRecord) => void
  onStopListening: () => void
  onMix: (mix: ListenMix) => void
  onLoopBar: (bar: number) => void
  onClearHistory: () => void
  /** Makes a practice piece from the selected bars. */
  onDrill: () => void
  /** Practises the bars that keep going wrong, one passage after another. */
  onPractiseMistakes: (passages: MistakePassage[]) => void
}

export function PracticePanel({ state, actions, speed, drums, takes, progress, recorded, listening, onListen, onStopListening, onMix, onLoopBar, onClearHistory, onDrill, onPractiseMistakes }: Props) {
  const heard = takes.find((take) => take.id === listening.takeId)
  const mistakes = useMemo(() => mistakePassages(takes), [takes])
  const [historyOpen, setHistoryOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [report, setReport] = useState<TakeDetails | null>(null)
  const following = state.phase === 'following'
  const recording = state.phase === 'recording' || state.phase === 'starting' || following
  const measuring = recording && state.kind === 'measure'
  const { trainer } = state
  const practising = (recording && state.kind === 'practice') || trainer.running
  const busy = recording || trainer.running
  // Notes have come due and nothing at all was heard: most likely the wrong input.
  const deaf = state.phase === 'recording' && state.kind === 'practice' && state.live !== null && state.live.total >= 8 && state.live.heard === 0
  // A focused button can go away as a take begins or ends; the keyboard then stays in the panel.
  const panel = useRef<HTMLElement>(null)
  const focused = useRef<Element | null>(null)
  const onFocus = (event: FocusEvent) => {
    // A dialog opened from here gives the keyboard back by itself.
    focused.current = event.target.closest('dialog') ? null : event.target
  }
  useLayoutEffect(() => {
    if (!focused.current || focused.current.isConnected) return
    focused.current = null
    if (document.activeElement === document.body) panel.current?.focus({ preventScroll: true })
  })
  // Settings make way for the take, and for its result.
  if (practising && settingsOpen) setSettingsOpen(false)

  return (
    <section className="practice" aria-label="Practice" ref={panel} tabIndex={-1} onFocus={onFocus} onBlur={() => (focused.current = null)}>
      {state.error && (
        <p className="practice-message error-text" role="alert">
          {state.error}
          {!state.micReady && !state.micOpening && !busy && (
            <>
              {' '}
              Without it, Play just plays the song.{' '}
              <button type="button" className="toggle" onClick={actions.retryMic}>
                Try again
              </button>
            </>
          )}
        </p>
      )}
      {state.notice && (
        <p className="practice-message" role="status">
          {state.notice}
        </p>
      )}

      {/* One line. During a take it says how it goes, and nothing else is in the way. */}
      <div className="practice-row practice-main">
        {practising ? (
          <>
            <span className="practice-live" role="status">
              {recording
                ? state.live
                  ? `${state.live.hit} / ${state.live.total} ${state.listen === 'rhythm' && state.kind === 'practice' ? 'beats' : 'notes'}`
                  : 'Listening…'
                : // Between two rounds of the trainer: how the last one went.
                  state.result && `${state.result.summary.hit} of ${state.result.summary.scored} notes`}
            </span>
            {deaf && <span className="practice-message">Nothing heard: check the input.</span>}
            {trainer.focus && (
              <span className="practice-message trainer-focus" role="status">
                <strong>{trainer.focus}</strong>
              </span>
            )}
            {trainer.status && (
              <span className="practice-message trainer-status" role="status">
                {trainer.status}
              </span>
            )}
            {state.pass > 0 && (
              <span className="practice-message" role="status">
                Looping: pass {state.pass}
                {state.passes.length > 0 && <>. Last passes: {state.passes.slice(-4).map(percent).join(', ')}</>}
              </span>
            )}
            {following && state.wait && (
              <>
                <span className="practice-message wait-status" role="status">
                  Bar {state.wait.bar + 1}:{' '}
                  {state.wait.wrong === null ? (
                    'play the note at the cursor.'
                  ) : state.wait.wrong === 'chord' ? (
                    <strong>not the whole chord yet, try again.</strong>
                  ) : (
                    <strong>heard {noteName(state.wait.wrong)}, try again.</strong>
                  )}
                  {state.wait.passes > 0 && <> {state.wait.passes} times through.</>}
                </span>
                <span className="practice-spacer" />
                <button type="button" className="toggle" title="Move on when the microphone will not catch this note" onClick={actions.skipWaitNote}>
                  Skip note
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <div className="practice-ways" role="group" aria-label="What Play starts">
              {WAYS.map(({ way, label, short, icon, about }) => (
                <button
                  key={way}
                  type="button"
                  className="toggle"
                  aria-label={label}
                  aria-pressed={state.way === way}
                  disabled={busy}
                  title={about}
                  onClick={() => actions.setWay(way)}
                >
                  <Icon name={icon} />
                  <span className="practice-label">{label}</span>
                  <span className="practice-short">{short}</span>
                </button>
              ))}
            </div>
            {state.micOpening && <MicWait />}
            <span className="practice-spacer" />
            <button
              type="button"
              className="toggle"
              disabled={busy}
              aria-label="Make drill"
              title="Turn the selected bars into an exercise: slow, in chunks, in other rhythms and on other strings"
              onClick={onDrill}
            >
              <Icon name="exercise" />
              <span className="practice-label">Make drill</span>
            </button>
            <button
              type="button"
              className="toggle"
              aria-label={`History${takes.length > 0 ? `, ${takes.length} takes` : ''}`}
              title="History"
              aria-expanded={historyOpen}
              aria-pressed={historyOpen}
              onClick={() => setHistoryOpen((open) => !open)}
            >
              <Icon name="history" />
              <span className="practice-label">History{takes.length > 0 ? ` (${takes.length})` : ''}</span>
            </button>
            <button
              type="button"
              className="toggle"
              aria-label="Practice settings"
              title="Input, delay, scoring and trainer settings"
              aria-expanded={settingsOpen}
              aria-pressed={settingsOpen}
              onClick={() => setSettingsOpen((open) => !open)}
            >
              <Icon name="settings" />
              <span className="practice-label">Settings</span>
            </button>
          </>
        )}
      </div>

      {settingsOpen && (
        <div className="practice-groups">
          <fieldset className="practice-group">
            <legend>Input</legend>
            <label className="field">
              <span>Input</span>
              <select
                value={state.inputId ?? ''}
                disabled={busy || state.inputs.length === 0}
                onChange={(event) => actions.selectInput(event.target.value)}
              >
                {state.inputs.length === 0 && <option value="">No input</option>}
                {state.inputs.map((input) => (
                  <option key={input.id} value={input.id}>
                    {input.label}
                  </option>
                ))}
              </select>
            </label>
            <div
              className="meter"
              role="meter"
              aria-label="Input level"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(Math.min(1, state.level) * 100)}
            >
              <div style={{ width: `${Math.min(100, Math.sqrt(state.level) * 100)}%` }} />
            </div>
            <label className="field">
              <span>Delay</span>
              <select
                value={state.mode}
                disabled={busy}
                onChange={(event) => actions.setMode(event.target.value === 'measured' ? 'measured' : 'auto')}
              >
                <option value="auto">Automatic, from your playing</option>
                <option value="measured" disabled={state.measuredMs === null}>
                  {state.measuredMs === null ? 'Measured (not measured yet)' : `Measured, ${state.measuredMs} ms`}
                </option>
              </select>
            </label>
            <button
              type="button"
              className="toggle"
              disabled={!state.micReady || state.micOpening}
              title="Hold a headphone against the microphone and let the app time its own sound"
              onClick={measuring ? actions.stop : actions.measure}
            >
              {measuring ? 'Stop measuring' : 'Measure delay'}
            </button>
          </fieldset>
          <fieldset className="practice-group">
            <legend>Scoring</legend>
            <label className="field inline">
              <span>Timing</span>
              <select
                value={state.leeway}
                disabled={busy}
                title="How far from the beat a note may be and still count as on time"
                onChange={(event) => actions.setLeeway(event.target.value as TimingLeeway)}
              >
                {TIMING_LEEWAYS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field inline">
              <span>Listen for</span>
              <select
                value={state.listen}
                disabled={busy}
                title="Timing only counts any note played on the beat, muted strums and chugs too, for strumming parts. Wait mode always listens for the notes."
                onChange={(event) => actions.setListen(event.target.value as ListenFor)}
              >
                <option value="notes">Notes and timing</option>
                <option value="rhythm">Timing only</option>
              </select>
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={state.liveMarks}
                onChange={(event) => actions.setLiveMarks(event.target.checked)}
              />
              Mark notes while playing
            </label>
          </fieldset>
          <fieldset className="practice-group">
            <legend>Speed trainer</legend>
            <label className="field inline">
              <span>Move up at</span>
              <select
                value={trainer.threshold}
                disabled={busy}
                onChange={(event) => actions.setTrainer({ threshold: Number(event.target.value) })}
              >
                {TRAINER_THRESHOLDS.map((value) => (
                  <option key={value} value={value}>
                    {percent(value)} played
                  </option>
                ))}
              </select>
            </label>
            <label className="field inline">
              <span>Raise tempo by</span>
              <select
                value={trainer.step}
                disabled={busy}
                onChange={(event) => actions.setTrainer({ step: Number(event.target.value) })}
              >
                {TRAINER_STEPS.map((value) => (
                  <option key={value} value={value}>
                    {percent(value)}
                  </option>
                ))}
              </select>
            </label>
          </fieldset>
        </div>
      )}

      {drums && !busy && (
        <p className="practice-message">Practice listens for pitched notes, so on this track Play just plays the song.</p>
      )}
      {state.way === 'trainer' && !drums && !busy && !trainer.status && (
        <p className="practice-message">
          {speed >= 1
            ? 'The trainer raises the tempo up to the written one. Lower the tempo first, and select the bars to repeat.'
            : `The trainer repeats the selected bars from ${percent(speed)} tempo and moves up each time you play ${percent(trainer.threshold)} of the notes.`}
        </p>
      )}
      {trainer.status && !practising && (
        <p className="practice-message trainer-status" role="status">
          {trainer.status}
        </p>
      )}
      {!practising && state.phase === 'results' && state.passes.length > 1 && (
        <p className="practice-message">
          {state.passes.length} passes: {state.passes.map(percent).join(', ')}. The result below is
          the last one.
        </p>
      )}
      {!following && state.waitSummary && (
        <div className="practice-results" role="status">
          <div className="practice-score">
            <strong>{percent(state.waitSummary.firstTry / state.waitSummary.notes)}</strong>
            <span>
              {state.waitSummary.firstTry} of {state.waitSummary.notes} notes first time
            </span>
          </div>
          <ul className="practice-breakdown">
            <li>
              <Shape mark="onTime" />
              {state.waitSummary.firstTry} first time
            </li>
            <li>
              <Shape mark="late" />
              {state.waitSummary.retried} after another try
            </li>
            <li>
              <Shape mark="missed" />
              {state.waitSummary.skipped} skipped
            </li>
          </ul>
          {state.waitSummary.troubleBars.length > 0 && (
            <p className="practice-detail">
              Worth another look: {state.waitSummary.troubleBars.length === 1 ? 'bar' : 'bars'}{' '}
              {state.waitSummary.troubleBars.map((bar) => bar + 1).join(', ')}.
            </p>
          )}
          <button type="button" className="toggle" aria-label="Clear results" title="Clear results" onClick={actions.dismissResult}>
            <Icon name="close" />
            <span className="practice-label">Clear results</span>
          </button>
        </div>
      )}
      {measuring && (
        <p className="practice-message" role="status">
          Measuring: hold one headphone right against the microphone. The track plays on its own for
          a few bars; press Stop when it has.
        </p>
      )}
      {!practising && state.phase === 'results' && state.result && (
        <Results
          result={state.result}
          habit={timingHabits(takes)[0]?.text}
          mistakes={mistakes}
          onMistakes={() => onPractiseMistakes(mistakes)}
          onClear={actions.dismissResult}
          onSave={state.canSave ? actions.saveTake : undefined}
          onReport={state.canSave ? () => setReport(actions.takeDetails()) : undefined}
        />
      )}
      {report && <TakeReportDialog details={report} onSave={actions.saveTake} onClose={() => setReport(null)} />}
      {listening.takeId && (
        <div className="listen-bar" role="group" aria-label="Listening back">
          <span className="listen-what">{listening.loading ? 'Getting the take ready…' : heard ? `Your take of ${when(heard.at)}` : 'Your take'}</span>
          <div className="listen-mix" role="group" aria-label="What to hear">
            {(
              [
                ['take', 'Your take'],
                ['both', 'Both'],
                ['original', 'Original'],
              ] as const
            ).map(([mix, label]) => (
              <button key={mix} type="button" className="toggle" aria-pressed={listening.mix === mix} onClick={() => onMix(mix)}>
                {label}
              </button>
            ))}
          </div>
          <button type="button" className="toggle" onClick={onStopListening}>
            <Icon name="stop" />
            Stop
          </button>
        </div>
      )}
      {listening.error && <p className="practice-message">{listening.error}</p>}
      {historyOpen && !practising && (
        <HistoryView
          takes={takes}
          progress={progress}
          disabled={busy}
          recorded={recorded}
          listening={listening}
          onListen={onListen}
          onLoopBar={onLoopBar}
          mistakes={mistakes}
          onPractiseMistakes={() => onPractiseMistakes(mistakes)}
          onClear={onClearHistory}
        />
      )}
    </section>
  )
}
