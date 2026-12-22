import { type ReactNode, useEffect, useId, useRef } from 'react'
import {
  canSwap,
  CHORD_GROUPS,
  pairKey,
  pairProgress,
  perMinute,
  rateLabel,
  resultsFor,
  SWAP_TUNINGS,
  swapShape,
  type SwapResult,
  TIME_CHOICES,
  timeLabel,
} from '../exercises/chordSwap'
import { useChordSwap } from '../exercises/useChordSwap'
import { takeTime } from '../lib/format'
import { useModal } from '../lib/useModal'
import { useWakeLock } from '../lib/wakeLock'
import { ChordDiagram } from './ChordDiagram'
import { Icon } from './Icon'

interface Props {
  onClose: () => void
}

/** How many runs the chart shows. */
const SHOWN_RUNS = 20
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
const swapsText = (count: number) => (count === 1 ? '1 swap' : `${count} swaps`)

/** Swaps per minute of a pair's latest runs as a line, oldest on the left. */
function RateTrend({ results }: { results: SwapResult[] }) {
  const shown = results.slice(-SHOWN_RUNS)
  const rates = shown.map(perMinute)
  const width = 280
  const height = 84
  const left = 30
  const right = 34
  const pad = 8
  const top = Math.max(10, Math.ceil(Math.max(...rates) / 10) * 10)
  const x = (index: number) => (shown.length === 1 ? (left + width - right) / 2 : left + (index / (shown.length - 1)) * (width - left - right))
  const y = (rate: number) => pad + (1 - rate / top) * (height - 2 * pad)
  const last = rates[rates.length - 1]
  return (
    <svg
      className="trend"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Swaps per minute in the last ${shown.length} runs: from ${rateLabel(rates[0])} to ${rateLabel(last)}`}
    >
      {[0, top / 2, top].map((level) => (
        <g key={level}>
          <line className="trend-grid" x1={left} x2={width - right} y1={y(level)} y2={y(level)} />
          <text className="trend-axis" x={left - 6} y={y(level) + 3.5} textAnchor="end">
            {level}
          </text>
        </g>
      ))}
      <polyline className="trend-line" points={rates.map((rate, index) => `${x(index)},${y(rate)}`).join(' ')} />
      {shown.map((result, index) => (
        <g key={result.at}>
          <circle className="trend-point" cx={x(index)} cy={y(rates[index])} r={4} />
          {/* A larger invisible target, so the detail is easy to hover. */}
          <circle cx={x(index)} cy={y(rates[index])} r={9} fill="transparent">
            <title>{`${takeTime(result.at)}: ${rateLabel(rates[index])} per minute (${swapsText(result.swaps)} in ${timeLabel(result.seconds)})`}</title>
          </circle>
        </g>
      ))}
      <text className="trend-value" x={x(shown.length - 1) + 8} y={y(last) + 4}>
        {rateLabel(last)}
      </text>
    </svg>
  )
}

/** An exercise: change between two chords as often as you can before the time is up. */
export function ChordSwapDialog({ onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const { view, settings, results, changeSettings, start, stop } = useChordSwap()

  useModal(dialog)

  const inRun = view.phase === 'opening' || view.phase === 'count' || view.phase === 'playing'
  // Both hands are on the guitar, so nothing else keeps a phone's screen awake.
  useWakeLock(inRun)

  // The button pressed goes away with its part of the dialog, so focus moves to what replaces it.
  const part = inRun ? 'run' : view.phase === 'done' ? 'done' : 'setup'
  const partRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (part !== 'setup') partRef.current?.focus()
  }, [part])

  const { chords } = settings
  const pair = resultsFor(results, chords)
  const others = pairProgress(results).filter((item) => pairKey(item.chords) !== pairKey(chords))
  const playable = canSwap(chords)

  const choose = (index: 0 | 1, chord: string) => {
    const other = chords[index === 0 ? 1 : 0]
    // Choosing the chord on the other side turns the pair round.
    const mate = chord === other ? chords[index] : other
    changeSettings({ chords: index === 0 ? [chord, mate] : [mate, chord] })
  }

  const progress = (title: ReactNode) =>
    pair.length > 0 && (
      <div className="chord-swap-progress">
        <h3>{title}</h3>
        <RateTrend results={pair} />
        <p className="find-note-meta">
          {pair.length === 1 ? '1 run' : `${pair.length} runs`} · best {rateLabel(Math.max(...pair.map(perMinute)))} a minute
        </p>
      </div>
    )

  const { strum, result, before } = view
  const said =
    strum?.kind === 'unclear'
      ? strum.missing.length > 0
        ? `Almost: ${strum.missing.join(' and ')} did not ring.`
        : `That did not sound like ${chords[view.wanted]}.`
      : strum?.kind === 'again'
        ? `Still ${chords[strum.chord]}. Now ${chords[view.wanted]}.`
        : ''
  const rate = result ? perMinute(result) : 0
  const slower =
    result && result.toFirst !== null && result.toSecond !== null && Math.abs(result.toFirst - result.toSecond) >= 0.2
      ? result.toFirst > result.toSecond
        ? { from: result.chords[1], to: result.chords[0] }
        : { from: result.chords[0], to: result.chords[1] }
      : null

  return (
    <dialog
      ref={dialog}
      className="dialog find-note chord-swap"
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <h2 id={`${id}-title`}>Chord swap</h2>

      {view.phase === 'setup' && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (playable) void start()
          }}
        >
          <p className="dialog-intro">Change between two chords as often as you can. A swap counts when every note of the other chord rings.</p>
          <div className="chord-swap-pair">
            {([0, 1] as const).map((index) => (
              <div key={index} className="chord-swap-choice">
                <label className="field">
                  <span>{index === 0 ? 'First chord' : 'Second chord'}</span>
                  <select value={chords[index]} onChange={(event) => choose(index, event.target.value)}>
                    {CHORD_GROUPS.map((group) => (
                      <optgroup key={group.name} label={group.name}>
                        {group.chords.map((chord) => (
                          <option key={chord.id} value={chord.id}>
                            {chord.id}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <ChordDiagram shape={swapShape(chords[index])} />
              </div>
            ))}
          </div>
          <div className="field-row exercise-options">
            <label className="field">
              <span>Time</span>
              <select value={settings.seconds} onChange={(event) => changeSettings({ seconds: Number(event.target.value) })}>
                {TIME_CHOICES.map((seconds) => (
                  <option key={seconds} value={seconds}>
                    {timeLabel(seconds)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Tuning</span>
              <select value={settings.tuning} onChange={(event) => changeSettings({ tuning: event.target.value })}>
                {SWAP_TUNINGS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {progress(
            <>
              {chords[0]} and {chords[1]}, swaps per minute
            </>,
          )}
          {others.length > 0 && (
            <details className="chord-swap-others">
              <summary>Other pairs ({others.length})</summary>
              <ul>
                {others.map((item) => (
                  <li key={pairKey(item.chords)}>
                    <button type="button" className="link-button" onClick={() => changeSettings({ chords: item.chords })}>
                      {item.chords[0]} and {item.chords[1]}
                    </button>
                    <span>
                      {item.runs > 1 ? `${rateLabel(item.first)} → ${rateLabel(item.latest)}` : rateLabel(item.latest)} a minute · best {rateLabel(item.best)}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {view.error && (
            <p className="dialog-error" role="alert">
              {view.error}
            </p>
          )}
          <div className="dialog-buttons">
            <button type="button" className="button" onClick={onClose}>
              Close
            </button>
            <button type="submit" className="button primary" disabled={!playable}>
              Start
            </button>
          </div>
        </form>
      )}

      {inRun && (
        <div className="find-note-game" ref={partRef} tabIndex={-1}>
          <div className="find-note-top">
            <span role="timer">{clock(view.left)}</span>
            <span />
            <span className="find-note-score">{view.phase === 'playing' ? swapsText(view.swaps) : ''}</span>
          </div>
          <div className="find-note-time" aria-hidden="true">
            <span style={{ transform: `scaleX(${view.share})` }} />
          </div>
          {view.phase === 'opening' && <p className="find-note-wait">Opening the microphone…</p>}
          {view.phase === 'count' && (
            <p className="find-note-count" role="status">
              {view.count}
            </p>
          )}
          {view.phase === 'playing' && (
            <>
              <div className="chord-swap-pair chord-swap-stage">
                {chords.map((chord, index) => (
                  <div key={chord} className="chord-swap-card" aria-current={index === view.wanted}>
                    <strong>{chord}</strong>
                    <ChordDiagram shape={swapShape(chord)} />
                  </div>
                ))}
              </div>
              <p className="find-note-status chord-swap-status" role="status">
                {said || '\u00a0'}
              </p>
            </>
          )}
          <div className="dialog-buttons">
            <button type="button" className="button" onClick={() => stop()}>
              Stop
            </button>
          </div>
        </div>
      )}

      {view.phase === 'done' && result && (
        <div className="find-note-results" ref={partRef} tabIndex={-1}>
          <div className="find-note-grade">{result.swaps}</div>
          <p className="find-note-final">
            {result.swaps === 1 ? 'swap' : 'swaps'} between {result.chords[0]} and {result.chords[1]} in {timeLabel(result.seconds)}
            {result.swaps > 0 && before && rate > before.best && <span className="find-note-best"> New best</span>}
          </p>
          {result.swaps === 0 ? (
            <p>No change was heard, so this run is not kept. Check that the guitar is in tune, that the tuning chosen matches it, and that the microphone hears it.</p>
          ) : (
            <>
              <dl className="find-note-stats">
                <div>
                  <dt>Per minute</dt>
                  <dd>{rateLabel(rate)}</dd>
                </div>
                <div>
                  <dt>Last time</dt>
                  <dd>{before ? rateLabel(before.last) : 'First run'}</dd>
                </div>
                <div>
                  <dt>Unclear strums</dt>
                  <dd>{result.unclear}</dd>
                </div>
              </dl>
              {slower && (
                <p className="chord-swap-slower">
                  <Icon name="swap" size={14} /> {slower.from} to {slower.to} is the slower way: {Math.max(result.toFirst!, result.toSecond!).toFixed(1)} s against{' '}
                  {Math.min(result.toFirst!, result.toSecond!).toFixed(1)} s back.
                </p>
              )}
              {pair.length > 1 && progress('Swaps per minute')}
            </>
          )}
          <div className="dialog-buttons">
            <button type="button" className="button" onClick={() => stop()}>
              Change settings
            </button>
            <button type="button" className="button primary" onClick={() => void start()}>
              Go again
            </button>
          </div>
        </div>
      )}
    </dialog>
  )
}
