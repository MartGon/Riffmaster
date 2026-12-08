import { useCallback, useId, useRef, useState } from 'react'
import { effectiveTempo, MAX_SPEED, MIN_SPEED, SPEED_STEP } from '../lib/format'
import { RAMP_EVERY, RAMP_STEPS, type Ramp } from '../lib/prefs'
import { Icon } from './Icon'
import { useDismiss } from './useDismiss'

interface Props {
  speed: number
  baseTempo: number
  ready: boolean
  isLooping: boolean
  ramp: Ramp
  /** A take or the speed trainer is under way, and sets the speed itself. */
  busy: boolean
  onSpeed: (speed: number) => void
  onRamp: (ramp: Ramp) => void
}

const UP_TO: number[] = []
for (let speed = MIN_SPEED; speed <= MAX_SPEED + 0.001; speed += SPEED_STEP) UP_TO.push(Math.round(speed * 100) / 100)

/**
 * The tempo shown in beats per minute and percent. Pressed, it offers the
 * written tempo and speeding up on each pass of a loop.
 */
export function TempoMenu({ speed, baseTempo, ready, isLooping, ramp, busy, onSpeed, onRamp }: Props) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const area = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setOpen(false), [])
  useDismiss(open, close, area, button)
  const percent = Math.round(speed * 100)
  const rampOn = ramp.on && !busy
  const change = (partial: Partial<Ramp>) => onRamp({ ...ramp, ...partial })
  const reached = speed >= ramp.upTo - 0.001

  return (
    <div
      className="tempo-more"
      ref={area}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={button}
        type="button"
        className="tempo-readout"
        disabled={!ready}
        title="Tempo: the written tempo (0), and speeding up on each loop. Slower or faster with − and +"
        aria-expanded={open}
        aria-controls={`${id}-menu`}
        onClick={() => setOpen(!open)}
      >
        <span>
          <strong>{ready ? effectiveTempo(baseTempo, speed) : '–'}</strong> bpm
        </span>
        <span className="tempo-percent">{percent}%</span>
        {rampOn && (
          <span className="tempo-ramp-mark" title="Speeding up on each loop">
            <Icon name="up" size={12} />
          </span>
        )}
      </button>
      {open && <div className="more-backdrop" onClick={() => setOpen(false)} />}
      <div id={`${id}-menu`} className="tempo-menu" role="group" aria-label="Tempo" hidden={!open}>
        {/* Drawn only when open: the tempo is shown again with every move of the song. */}
        {open && (
          <>
            <button
              type="button"
              className="button"
              title="Back to the written tempo (0)"
              aria-keyshortcuts="0"
              disabled={speed === 1}
              onClick={() => {
                onSpeed(1)
                setOpen(false)
              }}
            >
              Written tempo, {effectiveTempo(baseTempo, 1)} bpm
            </button>
            <label className="tempo-ramp-on">
              <input
                type="checkbox"
                checked={ramp.on}
                disabled={busy}
                onChange={(event) => change({ on: event.target.checked })}
              />
              <span>
                <strong>Faster on each loop</strong>
                <small>With Loop on, Play speeds up a little each time round, up to the tempo chosen.</small>
              </span>
            </label>
            <div className="tempo-ramp-settings">
              <label>
                By
                <select value={ramp.step} disabled={busy} onChange={(event) => change({ step: Number(event.target.value) })}>
                  {RAMP_STEPS.map((step) => (
                    <option key={step} value={step}>
                      {Math.round(step * 100)}%
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Every
                <select value={ramp.every} disabled={busy} onChange={(event) => change({ every: Number(event.target.value) })}>
                  {RAMP_EVERY.map((every) => (
                    <option key={every} value={every}>
                      {every === 1 ? 'pass' : `${every} passes`}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Up to
                <select value={ramp.upTo} disabled={busy} onChange={(event) => change({ upTo: Number(event.target.value) })}>
                  {UP_TO.map((upTo) => (
                    <option key={upTo} value={upTo}>
                      {Math.round(upTo * 100)}% ({effectiveTempo(baseTempo, upTo)} bpm)
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {ramp.on && (
              <p className="tempo-ramp-note" role="status">
                {busy
                  ? 'A take sets its own tempo; the speed trainer speeds up by itself.'
                  : !isLooping
                    ? 'Turn Loop on for it to speed up.'
                    : reached
                      ? `At ${Math.round(ramp.upTo * 100)}% already: it goes no faster.`
                      : null}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  )
}
