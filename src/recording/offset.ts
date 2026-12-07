import { magnitudeSpectrumOf } from '../practice/spectrum'
import { ANALYSIS_RATE } from './align'

/**
 * Finds how two recordings of the same song line up: the full band's, and
 * the version with the guitar taken out. Made from the same file, they line
 * up exactly; a backing track from somewhere else may start sooner or later.
 * The drums and bass are in both, so where things start (the onsets) is
 * compared, at every shift, and the shift where they agree best is taken.
 */

const WINDOW = 1024
const HOP = 256
/** One frame of the onset envelopes, in ms. */
export const OFFSET_FRAME_MS = (HOP * 1000) / ANALYSIS_RATE
/** Furthest apart the two are looked for, in ms. */
export const MAX_OFFSET_MS = 30000
/**
 * To be believed, the best shift must match at least this well (1 being
 * alike), and better by this much than any shift not next to it. Songs repeat
 * themselves, so a shift by a bar or two can match nearly as well; another
 * song matches no shift well.
 */
const LEAST_MATCH = 0.3
const MARGIN = 0.05
/** Shifts this near the best, in frames, are part of its peak. */
const NEAR = 8

const breather = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** How much starts in each frame, with the slow swell of loudness taken out. */
export async function onsetEnvelope(samples: Float32Array): Promise<Float32Array> {
  const frames = Math.max(1, Math.floor(samples.length / HOP))
  const flux = new Float32Array(frames)
  const top = Math.floor((8000 * WINDOW) / ANALYSIS_RATE)
  let previous: Float32Array | null = null
  const window = new Float32Array(WINDOW)
  for (let f = 0; f < frames; f++) {
    const start = f * HOP - WINDOW / 2
    for (let i = 0; i < WINDOW; i++) window[i] = samples[start + i] ?? 0
    const spectrum = magnitudeSpectrumOf(window, WINDOW)
    const logs = new Float32Array(top)
    let rise = 0
    for (let k = 1; k < top; k++) {
      logs[k] = Math.log1p(spectrum[k] * 100)
      if (previous) rise += Math.max(0, logs[k] - previous[k])
    }
    flux[f] = rise
    previous = logs
    if (f % 1000 === 999) await breather()
  }
  // Less the average of about a second around it, kept from going below nothing.
  const half = Math.round(500 / OFFSET_FRAME_MS)
  const sums = new Float64Array(frames + 1)
  for (let f = 0; f < frames; f++) sums[f + 1] = sums[f] + flux[f]
  const envelope = new Float32Array(frames)
  for (let f = 0; f < frames; f++) {
    const from = Math.max(0, f - half)
    const to = Math.min(frames, f + half + 1)
    envelope[f] = Math.max(0, flux[f] - (sums[to] - sums[from]) / (to - from))
  }
  return envelope
}

export interface Offset {
  /** How much later, in ms, the same moment comes in the second recording. */
  offsetMs: number
  /** Whether the best shift stands out enough to be believed; when not, the offset is 0. */
  sure: boolean
}

/** How the second recording lines up with the first, from their onset envelopes. */
export function findOffset(first: Float32Array, second: Float32Array, maxMs = MAX_OFFSET_MS): Offset {
  const maxLag = Math.min(Math.round(maxMs / OFFSET_FRAME_MS), Math.max(first.length, second.length))
  const lags = 2 * maxLag + 1
  const score = new Float64Array(lags)
  const a = centred(first)
  const b = centred(second)
  // A shift that leaves only a little of the two overlapping is not trusted.
  const least = Math.min(a.length, b.length) / 4
  for (let l = 0; l < lags; l++) {
    const lag = l - maxLag
    const from = Math.max(0, -lag)
    const to = Math.min(a.length, b.length - lag)
    if (to - from < least) {
      score[l] = Number.NaN
      continue
    }
    let sum = 0
    let aa = 0
    let bb = 0
    for (let i = from; i < to; i++) {
      const x = a[i]
      const y = b[i + lag]
      sum += x * y
      aa += x * x
      bb += y * y
    }
    score[l] = aa > 0 && bb > 0 ? sum / Math.sqrt(aa * bb) : 0
  }
  let best = -1
  for (let l = 0; l < lags; l++) if (!Number.isNaN(score[l]) && (best < 0 || score[l] > score[best])) best = l
  if (best < 0) return { offsetMs: 0, sure: false }
  let next = Number.NEGATIVE_INFINITY
  for (let l = 0; l < lags; l++) if (!Number.isNaN(score[l]) && Math.abs(l - best) > NEAR) next = Math.max(next, score[l])
  if (score[best] < LEAST_MATCH || score[best] - next < MARGIN) return { offsetMs: 0, sure: false }
  // Between frames: the peak of the parabola through the best and its neighbours.
  let shift = 0
  const left = score[best - 1]
  const right = score[best + 1]
  if (best > 0 && best < lags - 1 && !Number.isNaN(left) && !Number.isNaN(right)) {
    const curve = left - 2 * score[best] + right
    if (curve < 0) shift = Math.max(-0.5, Math.min(0.5, (0.5 * (left - right)) / curve))
  }
  return { offsetMs: Math.round((best - maxLag + shift) * OFFSET_FRAME_MS), sure: true }
}

function centred(values: Float32Array): Float32Array {
  let sum = 0
  for (const value of values) sum += value
  const mean = sum / Math.max(1, values.length)
  return values.map((value) => value - mean)
}
