import { describe, expect, it } from 'vitest'
import { synthesize } from '../practice/synth'
import { ANALYSIS_RATE } from './align'
import { findOffset, onsetEnvelope } from './offset'

/** A little random-number generator, so each run hears the same song. */
function seeded(seed: number) {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

/** A song of `seconds`: drums and bass, and a guitar part on its own. Hits fall unevenly, as played music does over a whole song. */
function song(seed: number, seconds: number) {
  const random = seeded(seed)
  const length = Math.ceil(seconds * ANALYSIS_RATE)
  const drums = new Float32Array(length)
  for (let t = 0.2; t < seconds - 0.2; t += 0.18 + random() * 0.5) {
    const at = Math.floor(t * ANALYSIS_RATE)
    const loud = 0.3 + random() * 0.5
    for (let i = 0; i < 1500 && at + i < length; i++) drums[at + i] += (random() * 2 - 1) * loud * Math.exp(-i / 300)
  }
  const bassNotes = []
  for (let t = 0.1; t < seconds - 1; t += 0.4 + random() * 0.8) bassNotes.push({ timeSec: t, midi: 33 + Math.floor(random() * 12), durationSec: 0.35 })
  const guitarNotes = []
  for (let t = 0.3; t < seconds - 1; t += 0.15 + random() * 0.3) guitarNotes.push({ timeSec: t, midi: 52 + Math.floor(random() * 20), durationSec: 0.14 })
  const bass = synthesize(bassNotes, ANALYSIS_RATE, seconds)
  const guitar = synthesize(guitarNotes, ANALYSIS_RATE, seconds, { pickNoise: 0.3 })
  const band = new Float32Array(length)
  const backing = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    backing[i] = drums[i] + bass[i] * 0.6
    band[i] = backing[i] + guitar[i] * 0.8
  }
  return { band, backing }
}

/** The sound moved later by `ms` (earlier, cutting its start, when negative). */
function moved(samples: Float32Array, ms: number): Float32Array {
  const shift = Math.round((ms / 1000) * ANALYSIS_RATE)
  if (shift >= 0) {
    const out = new Float32Array(samples.length + shift)
    out.set(samples, shift)
    return out
  }
  return samples.slice(-shift)
}

describe('lining up the version without guitar with the full band', () => {
  it('finds them together when one was made from the other', async () => {
    const { band, backing } = song(1, 40)
    const offset = findOffset(await onsetEnvelope(band), await onsetEnvelope(backing))
    expect(offset.sure).toBe(true)
    expect(Math.abs(offset.offsetMs)).toBeLessThanOrEqual(6)
  }, 60_000)

  it('finds a backing track that starts later', async () => {
    const { band, backing } = song(2, 40)
    const offset = findOffset(await onsetEnvelope(band), await onsetEnvelope(moved(backing, 1234)))
    expect(offset.sure).toBe(true)
    expect(Math.abs(offset.offsetMs - 1234)).toBeLessThanOrEqual(8)
  }, 60_000)

  it('finds a backing track that starts sooner', async () => {
    const { band, backing } = song(3, 40)
    const offset = findOffset(await onsetEnvelope(band), await onsetEnvelope(moved(backing, -2750)))
    expect(offset.sure).toBe(true)
    expect(Math.abs(offset.offsetMs + 2750)).toBeLessThanOrEqual(8)
  }, 60_000)

  it('is not sure of another song, and leaves it where it is', async () => {
    const offset = findOffset(await onsetEnvelope(song(4, 40).band), await onsetEnvelope(song(5, 40).backing))
    expect(offset).toEqual({ offsetMs: 0, sure: false })
  }, 60_000)
})
