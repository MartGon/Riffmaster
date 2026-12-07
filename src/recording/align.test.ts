import { describe, expect, it } from 'vitest'
import { synthesize, type SynthNote } from '../practice/synth'
import { align, ANALYSIS_RATE, keyShift, recordingFeatures, type TabSound, tabFeatures } from './align'

/** A riff over a bass line, 4/4 at 120 bpm: `bars` bars of eighth notes, changing chord every bar. */
function song(bars: number): { sounds: TabSound[]; barMs: number[] } {
  const roots = [40, 45, 43, 38, 40, 47, 45, 43]
  const sounds: TabSound[] = []
  const barMs: number[] = []
  for (let bar = 0; bar < bars; bar++) {
    const start = bar * 2000
    barMs.push(start)
    const root = roots[bar % roots.length]
    sounds.push({ ms: start, durationMs: 2000, midi: root })
    sounds.push({ ms: start + 1000, durationMs: 1000, midi: root + 12 })
    const shape = [0, 7, 12, 16, 19, 16, 12, 7].map((step, i) => (bar % 3 === 2 && i % 2 ? step + 2 : step))
    shape.forEach((step, i) => sounds.push({ ms: start + i * 250, durationMs: 250, midi: root + 12 + step }))
    // A drum hit on every beat.
    for (let beat = 0; beat < 4; beat++) sounds.push({ ms: start + beat * 500, durationMs: 100, midi: null })
  }
  return { sounds, barMs }
}

/** Plays the tab's pitched notes as a recording would, with its time line bent by `bend` (tab ms to recording ms). */
function perform(sounds: TabSound[], bend: (ms: number) => number, totalSec: number, transpose = 0): Float32Array {
  const notes: SynthNote[] = sounds
    .filter((sound) => sound.midi !== null)
    .map((sound) => ({ timeSec: bend(sound.ms) / 1000, midi: sound.midi! + transpose, durationSec: (bend(sound.ms + sound.durationMs) - bend(sound.ms)) / 1000 }))
    .sort((a, b) => a.timeSec - b.timeSec)
  // The synthesizer takes one note at a time in order; overlapping notes are mixed by rendering them apart.
  const out = new Float32Array(Math.ceil(totalSec * ANALYSIS_RATE))
  for (const note of notes) {
    const one = synthesize([note], ANALYSIS_RATE, totalSec, { pickNoise: 0.1 })
    for (let i = 0; i < out.length; i++) out[i] += one[i]
  }
  return out
}

async function errorsFor(bars: number, bend: (ms: number) => number, totalSec: number, transpose = 0) {
  const { sounds, barMs } = song(bars)
  const tab = tabFeatures(sounds, bars * 2000)
  const recording = await recordingFeatures(perform(sounds, bend, totalSec, transpose))
  const result = await align(tab, recording, barMs.map((ms, i) => ({ tick: i * 3840, ms })))
  const signed = result.anchors.map((anchor) => Math.round(anchor.ms - bend(barMs[anchor.tick / 3840])))
  if (process.env.DEBUG_ALIGN) console.log(signed.join(' '), result.confidence.toFixed(2))
  const errors = signed.map(Math.abs)
  return { result, errors, median: [...errors].sort((a, b) => a - b)[Math.floor(errors.length / 2)], worst: Math.max(...errors) }
}

describe('lining a recording up with the tab', () => {
  it('finds a recording that starts later and runs a little faster', async () => {
    const { result, median, worst } = await errorsFor(12, (ms) => 3200 + ms * 0.94, 28)
    expect(result.anchors.length).toBeGreaterThanOrEqual(11)
    expect(median).toBeLessThan(30)
    expect(worst).toBeLessThan(80)
    expect(result.confidence).toBeGreaterThan(0.4)
  }, 60_000)

  it('follows a tempo that drifts', async () => {
    // Slower at first, then faster than the tab: a band that speeds up.
    const bend = (ms: number) => 1500 + ms * 1.05 - (ms * ms) / 400_000
    const { median, worst } = await errorsFor(12, bend, 28)
    expect(median).toBeLessThan(30)
    expect(worst).toBeLessThan(90)
  }, 60_000)

  it('finds the recording a semitone lower than the tab', async () => {
    const { result, median } = await errorsFor(8, (ms) => 1000 + ms, 19, -1)
    expect(result.keyShift).toBe(-1)
    expect(median).toBeLessThan(40)
  }, 60_000)

  it('says when the recording is something else', async () => {
    const { sounds } = song(8)
    const tab = tabFeatures(sounds, 16000)
    // A different song: one note held through.
    const other = await recordingFeatures(synthesize([{ timeSec: 0, midi: 61, durationSec: 18 }], ANALYSIS_RATE, 18))
    const result = await align(tab, other, [{ tick: 0, ms: 0 }])
    expect(result.confidence).toBeLessThan(0.2)
  }, 60_000)

  it('names the key shift from the notes alone', () => {
    const { sounds } = song(8)
    const tab = tabFeatures(sounds, 16000)
    const up = tabFeatures(sounds.map((sound) => ({ ...sound, midi: sound.midi === null ? null : sound.midi + 2 })), 16000)
    expect(keyShift(tab, tab)).toBe(0)
    expect(keyShift(tab, up)).toBe(2)
  })
})
