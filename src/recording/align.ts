import { magnitudeSpectrumOf } from '../practice/spectrum'
import type { Anchor } from './syncMap'

/**
 * Lines a recording up with the tab without help: both are turned into a
 * row of short frames, each saying which of the twelve notes sound (chroma)
 * and how much starts there (onsets), the tab's from its notes and the
 * recording's from its sound. Dynamic time warping then finds the path
 * through both that matches best, first roughly over the whole recording,
 * then closely along that rough path. The tab must be matched from its start
 * to its end; the recording may have more before and after it.
 */

/** Rate the recording is analysed at. */
export const ANALYSIS_RATE = 22050
const WINDOW = 4096
const ONSET_WINDOW = 1024
const HOP = 512
/** Length of one frame, about 23 ms. */
export const FRAME_MS = (HOP * 1000) / ANALYSIS_RATE
/** Frames per rough frame, about 190 ms. */
const COARSE = 8
/** How far the close search may stray from the rough path, in frames. */
const BAND = 24
/** Weight of onsets against chroma in the cost of matching two frames. */
const ONSET_WEIGHT = 0.6

/** A note of the tab on its own time line: ms at the written tempo. Drums have no pitch. */
export interface TabSound {
  ms: number
  durationMs: number
  midi: number | null
}

export interface Features {
  frames: number
  /** 12 values per frame, each frame of unit length. */
  chroma: Float32Array
  /** How much starts in each frame, from 0 to about 1. */
  onset: Float32Array
}

/** Spreads energy into the pitch classes; each FFT bin goes to the nearest semitone, weighted by how close it is. */
const binMap = (() => {
  const pc = new Int8Array(WINDOW / 2).fill(-1)
  const weight = new Float32Array(WINDOW / 2)
  for (let k = 1; k < WINDOW / 2; k++) {
    const hz = (k * ANALYSIS_RATE) / WINDOW
    if (hz < 70 || hz > 5000) continue
    const midi = 69 + 12 * Math.log2(hz / 440)
    const nearest = Math.round(midi)
    pc[k] = ((nearest % 12) + 12) % 12
    weight[k] = Math.max(0, 1 - 2 * Math.abs(midi - nearest))
  }
  return { pc, weight }
})()

function normalize(chroma: Float32Array, frames: number): void {
  for (let f = 0; f < frames; f++) {
    let sum = 0
    for (let p = 0; p < 12; p++) {
      // Compressed, so loud notes do not drown the rest; a floor turns silence into an even spread.
      const value = Math.log1p(chroma[f * 12 + p] * 100) + 0.02
      chroma[f * 12 + p] = value
      sum += value * value
    }
    const length = Math.sqrt(sum)
    for (let p = 0; p < 12; p++) chroma[f * 12 + p] /= length
  }
}

/** Takes away the slowly changing level of a row and scales what is left to about 0..1. */
function peaks(values: Float32Array): Float32Array {
  const out = new Float32Array(values.length)
  const half = 8
  for (let i = 0; i < values.length; i++) {
    let sum = 0
    let n = 0
    for (let j = Math.max(0, i - half); j <= Math.min(values.length - 1, i + half); j++, n++) sum += values[j]
    out[i] = Math.max(0, values[i] - sum / n)
  }
  const sorted = Float32Array.from(out).sort()
  const high = sorted[Math.floor(sorted.length * 0.98)] || sorted[sorted.length - 1] || 1
  for (let i = 0; i < out.length; i++) out[i] = Math.min(1.5, out[i] / high)
  return out
}

/** Gives the browser a moment, so a long analysis does not freeze the page. */
const breather = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** Features of a recording, from its sound at ANALYSIS_RATE, mono. */
export async function recordingFeatures(samples: Float32Array, onProgress?: (share: number) => void): Promise<Features> {
  const frames = Math.max(1, Math.floor(samples.length / HOP))
  const chroma = new Float32Array(frames * 12)
  const flux = new Float32Array(frames)
  let previous: Float32Array | null = null
  // Onsets come from a short window, which places them closely; chroma needs the long one to tell notes apart.
  const fluxTop = Math.floor((8000 * ONSET_WINDOW) / ANALYSIS_RATE)
  const slice = (size: number, center: number) => {
    const start = center - size / 2
    if (start >= 0 && start + size <= samples.length) return samples.subarray(start, start + size)
    const window = new Float32Array(size)
    for (let i = 0; i < size; i++) window[i] = samples[start + i] ?? 0
    return window
  }
  for (let f = 0; f < frames; f++) {
    const center = f * HOP
    const spectrum = magnitudeSpectrumOf(slice(WINDOW, center), WINDOW)
    for (let k = 1; k < WINDOW / 2; k++) {
      const p = binMap.pc[k]
      if (p >= 0) chroma[f * 12 + p] += spectrum[k] * spectrum[k] * binMap.weight[k]
    }
    const short = magnitudeSpectrumOf(slice(ONSET_WINDOW, center), ONSET_WINDOW)
    const logs = new Float32Array(fluxTop)
    let rise = 0
    for (let k = 1; k < fluxTop; k++) {
      logs[k] = Math.log1p(short[k] * 100)
      if (previous) rise += Math.max(0, logs[k] - previous[k])
    }
    flux[f] = rise
    previous = logs
    if (f % 400 === 399) {
      onProgress?.(f / frames)
      await breather()
    }
  }
  normalize(chroma, frames)
  return { frames, chroma, onset: peaks(flux) }
}

/** Features of the tab, on its own time line, ending `tailMs` after its last note. */
export function tabFeatures(sounds: readonly TabSound[], totalMs: number): Features {
  const frames = Math.max(1, Math.ceil(totalMs / FRAME_MS) + 1)
  const chroma = new Float32Array(frames * 12)
  const onset = new Float32Array(frames)
  for (const sound of sounds) {
    const first = Math.round(sound.ms / FRAME_MS)
    if (first < 0 || first >= frames) continue
    onset[first] += 1
    if (first + 1 < frames) onset[first + 1] += 0.5
    if (first > 0) onset[first - 1] += 0.25
    if (sound.midi === null) continue
    const pc = ((Math.round(sound.midi) % 12) + 12) % 12
    // The recording's chroma hears overtones as well: the fifth an octave up, then the third.
    const shares: [number, number][] = [
      [pc, 1],
      [(pc + 7) % 12, 0.3],
      [(pc + 4) % 12, 0.12],
    ]
    const ringMs = Math.min(Math.max(sound.durationMs, FRAME_MS), 3000)
    const last = Math.min(frames - 1, Math.round((sound.ms + ringMs) / FRAME_MS))
    // Low notes carry more energy in a mix; their level falls as a plucked string's does.
    const level = sound.midi < 52 ? 1.4 : 1
    // The recording's long window hears a note coming before it starts, half a window ahead at most.
    const ahead = Math.round(WINDOW / 2 / HOP)
    for (let f = Math.max(0, first - ahead); f <= last; f++) {
      const energy = f < first ? level * 0.5 * (1 - (first - f) / (ahead + 1)) : level * Math.exp(-((f - first) * FRAME_MS) / 900)
      for (const [p, share] of shares) chroma[f * 12 + p] += energy * share
    }
  }
  normalize(chroma, frames)
  return { frames, chroma, onset: peaks(onset) }
}

/** The same features, `factor` frames to one: chroma averaged, onsets at their strongest. */
function coarsen(features: Features, factor: number): Features {
  const frames = Math.ceil(features.frames / factor)
  const chroma = new Float32Array(frames * 12)
  const onset = new Float32Array(frames)
  for (let f = 0; f < features.frames; f++) {
    const c = Math.floor(f / factor)
    for (let p = 0; p < 12; p++) chroma[c * 12 + p] += features.chroma[f * 12 + p]
    onset[c] = Math.max(onset[c], features.onset[f])
  }
  for (let c = 0; c < frames; c++) {
    let sum = 0
    for (let p = 0; p < 12; p++) sum += chroma[c * 12 + p] ** 2
    const length = Math.sqrt(sum) || 1
    for (let p = 0; p < 12; p++) chroma[c * 12 + p] /= length
  }
  return { frames, chroma, onset }
}

/** The tab's chroma turned by `shift` semitones, for a recording in another key. */
function transpose(features: Features, shift: number): Features {
  if (shift === 0) return features
  const chroma = new Float32Array(features.chroma.length)
  for (let f = 0; f < features.frames; f++) {
    for (let p = 0; p < 12; p++) chroma[f * 12 + ((p + shift + 12) % 12)] = features.chroma[f * 12 + p]
  }
  return { ...features, chroma }
}

/**
 * How many semitones the recording sounds above the tab, from how often each
 * note sounds in both: -6 to 5, 0 when they agree.
 */
export function keyShift(tab: Features, recording: Features): number {
  const sums = (features: Features) => {
    const out = new Float64Array(12)
    for (let f = 0; f < features.frames; f++) for (let p = 0; p < 12; p++) out[p] += features.chroma[f * 12 + p]
    const mean = out.reduce((a, b) => a + b, 0) / 12
    return out.map((value) => value - mean)
  }
  const a = sums(tab)
  const b = sums(recording)
  let best = 0
  let bestScore = -Infinity
  for (let shift = -6; shift <= 5; shift++) {
    let score = 0
    for (let p = 0; p < 12; p++) score += a[p] * b[(p + shift + 12) % 12]
    // A small preference for no shift, which is by far the most common.
    if (shift === 0) score *= 1.15
    if (score > bestScore) {
      bestScore = score
      best = shift
    }
  }
  return best
}

function cost(tab: Features, i: number, recording: Features, j: number): number {
  let dot = 0
  for (let p = 0; p < 12; p++) dot += tab.chroma[i * 12 + p] * recording.chroma[j * 12 + p]
  return 1 - dot + ONSET_WEIGHT * Math.abs(tab.onset[i] - recording.onset[j])
}

/** Columns of the recording allowed for each row of the tab, both ends included. */
interface Band {
  lo: Int32Array
  hi: Int32Array
}

/**
 * Subsequence dynamic time warping within a band: every tab frame is matched,
 * and the recording may start and end anywhere. Steps go one frame on both,
 * or two on one and one on the other, so the recording's tempo may be from
 * half to twice the tab's. Returns, for each tab frame, the recording frame
 * matched with it, and the mean cost along the path.
 */
function warp(tab: Features, recording: Features, band: Band): { match: Float64Array; meanCost: number } {
  const n = tab.frames
  const offsets = new Int32Array(n + 1)
  for (let i = 0; i < n; i++) offsets[i + 1] = offsets[i] + Math.max(0, band.hi[i] - band.lo[i] + 1)
  const total = new Float32Array(offsets[n]).fill(Infinity)
  const step = new Int8Array(offsets[n])
  const at = (i: number, j: number) => (i < 0 || j < band.lo[i] || j > band.hi[i] ? Infinity : total[offsets[i] + j - band.lo[i]])
  for (let i = 0; i < n; i++) {
    for (let j = band.lo[i]; j <= band.hi[i]; j++) {
      const c = cost(tab, i, recording, j)
      let best: number
      let choice = 0
      if (i === 0) best = 0
      else {
        best = at(i - 1, j - 1)
        const slower = at(i - 1, j - 2)
        // Every tab frame is counted once, so squeezing the tab is no cheaper than following it.
        const faster = at(i - 2, j - 1) + (i >= 2 && j - 1 >= 0 ? cost(tab, i - 1, recording, j) : Infinity)
        if (slower < best) {
          best = slower
          choice = 1
        }
        if (faster < best) {
          best = faster
          choice = 2
        }
        // The first rows may also start anywhere in their band.
        if (!Number.isFinite(best) && i < 3) best = 0
      }
      total[offsets[i] + j - band.lo[i]] = best + c
      step[offsets[i] + j - band.lo[i]] = choice
    }
  }
  let j = band.lo[n - 1]
  for (let k = band.lo[n - 1]; k <= band.hi[n - 1]; k++) if (at(n - 1, k) < at(n - 1, j)) j = k
  const meanCost = at(n - 1, j) / n
  const match = new Float64Array(n).fill(-1)
  let i = n - 1
  while (i >= 0) {
    match[i] = j
    const choice = step[offsets[i] + j - band.lo[i]]
    if (choice === 2) {
      // Two tab frames to one of the recording: the one skipped shares it.
      if (i - 1 >= 0) match[i - 1] = j
      i -= 2
      j -= 1
    } else {
      i -= 1
      j -= choice === 1 ? 2 : 1
    }
    if (i >= 0 && (j < band.lo[i] || j > band.hi[i])) j = Math.min(band.hi[i], Math.max(band.lo[i], j))
  }
  // Rows the path stepped over take the frame between their neighbours.
  for (let k = 0; k < n; k++) if (match[k] < 0) match[k] = k > 0 ? match[k - 1] : 0
  return { match, meanCost }
}

export interface Alignment {
  anchors: Anchor[]
  /** Semitones the recording sounds above the tab. */
  keyShift: number
  /** How much better than chance tab and recording matched along the path, from 0 (no better) to 1. */
  confidence: number
}

/**
 * Lines the tab up with the recording. `bars` are the tab's bar starts in
 * playback order, with their ms on the tab's time line; each gets an anchor.
 */
export async function align(
  tab: Features,
  recording: Features,
  bars: readonly { tick: number; ms: number }[],
): Promise<Alignment> {
  const shift = keyShift(tab, recording)
  const turned = transpose(tab, shift)

  const roughTab = coarsen(turned, COARSE)
  const roughRecording = coarsen(recording, COARSE)
  const full: Band = { lo: new Int32Array(roughTab.frames), hi: new Int32Array(roughTab.frames).fill(roughRecording.frames - 1) }
  const rough = warp(roughTab, roughRecording, full)
  await breather()

  // The close search keeps to the rough path, widened by the band.
  const lo = new Int32Array(turned.frames)
  const hi = new Int32Array(turned.frames)
  for (let i = 0; i < turned.frames; i++) {
    const r = Math.min(roughTab.frames - 1, Math.floor(i / COARSE))
    const next = Math.min(roughTab.frames - 1, r + 1)
    const fraction = (i % COARSE) / COARSE
    const center = (rough.match[r] + (rough.match[next] - rough.match[r]) * fraction) * COARSE + COARSE / 2
    lo[i] = Math.max(0, Math.floor(center - BAND))
    hi[i] = Math.min(recording.frames - 1, Math.ceil(center + BAND))
    if (hi[i] < lo[i]) hi[i] = lo[i]
  }
  const close = warp(turned, recording, { lo, hi })

  // Each frame's match, smoothed a little: the path moves in whole frames.
  const n = turned.frames
  const smooth = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    let sum = 0
    let count = 0
    for (let k = Math.max(0, i - 3); k <= Math.min(n - 1, i + 3); k++, count++) sum += close.match[k]
    smooth[i] = sum / count
  }
  const recordingMsAt = (tabMs: number) => {
    const position = Math.max(0, Math.min(n - 1, tabMs / FRAME_MS))
    const a = Math.floor(position)
    const b = Math.min(n - 1, a + 1)
    return (smooth[a] + (smooth[b] - smooth[a]) * (position - a)) * FRAME_MS
  }
  const anchors = steadyAnchors(bars.map((bar) => ({ tick: bar.tick, tab: bar.ms, ms: recordingMsAt(bar.ms) })))
  // How much better the path matches than frames picked at random from both.
  let random = 0
  let seed = 1
  const draws = 4000
  for (let k = 0; k < draws; k++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const i = seed % turned.frames
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    random += cost(turned, i, recording, seed % recording.frames)
  }
  const confidence = Math.max(0, Math.min(1, 1 - close.meanCost / (random / draws)))
  return { anchors, keyShift: shift, confidence }
}

/** Pace of the recording against the tab between two points. */
const paceOf = (a: { tab: number; ms: number }, b: { tab: number; ms: number }) => (b.ms - a.ms) / Math.max(1, b.tab - a.tab)

const middle = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length === 0 ? 0 : sorted[Math.floor(sorted.length / 2)]
}

/**
 * Drops anchors the path got wrong: a bar far off the line through its two
 * neighbours, where the path cut a corner, and bars at either end whose pace
 * breaks away from the bars next to them, where the path ran off into an
 * intro or an ending the tab does not have. The map runs on across the gaps.
 */
function steadyAnchors(input: { tick: number; tab: number; ms: number }[]): Anchor[] {
  const points = input.slice()
  // Ends first: how far the last (or first) stretch's pace strays from the stretches next to it.
  const ENDS = 0.04
  const strays = (pair: [typeof points[0], typeof points[0]], neighbours: (typeof points[0])[]) => {
    const paces = neighbours.slice(1).map((point, i) => paceOf(neighbours[i], point))
    const usual = middle(paces)
    return paces.length >= 3 && Math.abs(paceOf(pair[0], pair[1]) - usual) > usual * ENDS
  }
  while (points.length > 10 && strays([points[points.length - 2], points[points.length - 1]], points.slice(-10, -1))) points.pop()
  while (points.length > 10 && strays([points[0], points[1]], points.slice(1, 10))) points.shift()

  // Then single bars off the line through their neighbours, worst first.
  for (;;) {
    if (points.length < 4) break
    const off = points.map((point, i) => {
      if (i === 0 || i === points.length - 1) return 0
      const before = points[i - 1]
      const after = points[i + 1]
      return point.ms - (before.ms + (point.tab - before.tab) * paceOf(before, after))
    })
    const usual = middle(off.slice(1, -1).map(Math.abs))
    let worst = -1
    for (let i = 1; i < points.length - 1; i++) {
      if (Math.abs(off[i]) > Math.max(80, usual * 4) && (worst < 0 || Math.abs(off[i]) > Math.abs(off[worst]))) worst = i
    }
    if (worst < 0) break
    points.splice(worst, 1)
  }

  const out: Anchor[] = []
  for (const point of points) {
    if (out.length > 0 && point.ms <= out[out.length - 1].ms) continue
    out.push({ tick: point.tick, ms: Math.round(point.ms * 10) / 10 })
  }
  return out
}
