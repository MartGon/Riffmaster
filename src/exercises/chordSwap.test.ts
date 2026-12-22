import { beforeEach, describe, expect, it, vi } from 'vitest'
import { chordName } from '../chords/chords'
import { NoteDetector } from '../practice/detector'
import { synthesize } from '../practice/synth'
import {
  canSwap,
  CHORD_GROUPS,
  ChordSwapGame,
  type ChordSwapSettings,
  chordPitches,
  cleanResults,
  DEFAULT_SETTINGS,
  loadChordSwap,
  mergeResults,
  pairProgress,
  perMinute,
  resultsFor,
  saveChordSwap,
  type SwapResult,
} from './chordSwap'

const RATE = 48000
const settings = (a: string, b: string, change: Partial<ChordSwapSettings> = {}): ChordSwapSettings => ({ ...DEFAULT_SETTINGS, chords: [a, b], ...change })
const result = (at: number, swaps: number, chords: [string, string] = ['Am', 'C'], seconds = 60): SwapResult => ({ at, chords, seconds, swaps, unclear: 0, toFirst: 1, toSecond: 1 })

/** Strums the chords one after the other from 0.5 s, and plays them to a run through the note detector. */
function play(run: ChordSwapSettings, chords: string[], gapSec = 0.8) {
  const notes = chords.flatMap((id, i) =>
    chordPitches(id, run.tuning).map((midi, string) => ({ timeSec: 0.5 + i * gapSec + string * 0.012, midi, durationSec: gapSec - string * 0.012 - 0.01 })),
  )
  const audio = synthesize(notes, RATE, 0.5 + chords.length * gapSec + 0.5, { noiseFloor: 0.001 })
  const game = new ChordSwapGame(run, 0)
  const detector = new NoteDetector(RATE, (note) => game.hear(note))
  for (let i = 0; i < audio.length; i += 512) {
    detector.feed(audio.subarray(i, i + 512))
    game.settle((i + 512) / RATE)
  }
  detector.flush()
  game.settle(Number.POSITIVE_INFINITY)
  return game
}

describe('chord swap: the chords', () => {
  it('names each shape as its notes do', () => {
    for (const { id } of CHORD_GROUPS.flatMap((group) => group.chords)) expect(chordName(chordPitches(id))).toBe(id)
  })
  it('offers no two chords that sound the same notes', () => {
    const ids = CHORD_GROUPS.flatMap((group) => group.chords.map((chord) => chord.id))
    expect(ids.flatMap((a, i) => ids.slice(i + 1).filter((b) => !canSwap([a, b])))).toEqual([])
    expect(canSwap(['C', 'C'])).toBe(false)
  })
})

describe('chord swap: what counts, heard through the detector', () => {
  const pairs: [string, string][] = [['Am', 'C'], ['G', 'D'], ['Em', 'G'], ['Am', 'F'], ['C', 'F'], ['E', 'Am'], ['Bm', 'G'], ['E5', 'A5'],
    // One has all the notes of the other.
    ['Am', 'Am7'], ['Am', 'Fmaj7'], ['Em', 'Cmaj7'], ['C', 'Cadd9'], ['E', 'E5'],
    // Gm leaves a ghost of the F that would make it B♭.
    ['Gm', 'B♭']]
  it.each(pairs)('counts each change between %s and %s once', (a, b) => {
    const game = play(settings(a, b), [a, b, a, b, a, b])
    expect({ swaps: game.swaps, unclear: game.unclear }).toEqual({ swaps: 5, unclear: 0 })
  })
  it('does not count a chord strummed again', () => {
    expect(play(settings('Am', 'C'), ['Am', 'Am', 'Am', 'C', 'C', 'Am']).swaps).toBe(2)
  })
  it('does not count another chord', () => {
    const game = play(settings('Am', 'C'), ['Am', 'G', 'Am', 'D', 'C'])
    expect(game.swaps).toBe(1)
    expect(game.unclear).toBe(2)
  })
  it('hears the shapes on a guitar tuned down', () => {
    expect(play(settings('G', 'C', { tuning: 'eb' }), ['G', 'C', 'G', 'C']).swaps).toBe(3)
    expect(play(settings('G', 'C', { tuning: 'd' }), ['G', 'C', 'G', 'C']).swaps).toBe(3)
  })
  it('keeps up with two changes a second', () => {
    expect(play(settings('G', 'C'), Array.from({ length: 12 }, (_, i) => (i % 2 ? 'C' : 'G')), 0.5).swaps).toBe(11)
  })
})

describe('chord swap: the rules', () => {
  const Am = chordPitches('Am')
  const C = chordPitches('C')
  it('takes strums from the start to the end of the time, judged once their notes are known', () => {
    const game = new ChordSwapGame(settings('Am', 'C', { seconds: 30 }), 10)
    game.hear({ timeSec: 9.9, present: C })
    game.hear({ timeSec: 11, present: Am })
    const late: { timeSec: number; present?: number[] } = { timeSec: 39.9 }
    game.hear(late)
    game.hear({ timeSec: 40.1, present: Am })
    expect(game.settle(40)).toEqual([{ kind: 'first', chord: 0 }])
    expect(game.finished(40.1)).toBe(false)
    late.present = C
    expect(game.settle(40.2)).toEqual([{ kind: 'swap', chord: 1 }])
    expect(game.finished(40.5)).toBe(true)
    expect(game.swaps).toBe(1)
    expect(game.secondsLeft(20)).toBe(20)
    expect(game.secondsLeft(41)).toBe(0)
  })
  it('lets either chord come first, and says what was missing', () => {
    const game = new ChordSwapGame(settings('Am', 'C'), 0)
    game.hear({ timeSec: 1, present: C })
    game.hear({ timeSec: 2, present: [45, 52, 57] })
    game.hear({ timeSec: 3, present: [50] })
    expect(game.settle(4)).toEqual([
      { kind: 'first', chord: 1 },
      { kind: 'unclear', missing: ['C'] },
      { kind: 'unclear', missing: [] },
    ])
    expect(game.wanted).toBe(0)
  })
  it('times the changes each way', () => {
    const game = new ChordSwapGame(settings('Am', 'C'), 0)
    ;[[1, Am], [2, C], [4, Am], [5, C], [7, Am]].forEach(([timeSec, present]) => game.hear({ timeSec: timeSec as number, present: present as number[] }))
    game.settle(8)
    expect(game.result(settings('Am', 'C'), 99)).toEqual({ at: 99, chords: ['Am', 'C'], seconds: 60, swaps: 4, unclear: 0, toFirst: 2, toSecond: 1 })
  })
})

describe('chord swap: the results', () => {
  beforeEach(() => {
    const items = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) })
  })
  it('compares runs of any length, and either order of a pair', () => {
    expect(perMinute(result(1, 15, ['Am', 'C'], 30))).toBe(30)
    const all = [result(1, 20), result(2, 10, ['G', 'D']), result(3, 15, ['C', 'Am'], 30), result(4, 25)]
    expect(resultsFor(all, ['Am', 'C']).map((item) => item.at)).toEqual([1, 3, 4])
    expect(pairProgress(all)).toEqual([
      { chords: ['Am', 'C'], runs: 3, first: 20, latest: 25, best: 30 },
      { chords: ['G', 'D'], runs: 1, first: 10, latest: 10, best: 10 },
    ])
  })
  it('keeps settings and results, and drops what is malformed', () => {
    expect(loadChordSwap()).toEqual({ settings: DEFAULT_SETTINGS, results: [] })
    const store = { settings: settings('G', 'D', { seconds: 120 }), results: [result(1, 20)] }
    expect(saveChordSwap(store)).toBe(true)
    expect(loadChordSwap()).toEqual(store)
    expect(cleanResults([result(2, 5), result(1, 4), { ...result(3, 1), chords: ['Am', 'Zz'] }, { ...result(4, 1), seconds: 0 }, null]).map((item) => item.at)).toEqual([1, 2])
    expect(mergeResults([result(1, 4), result(3, 6)], [result(2, 5), result(3, 6)]).map((item) => item.at)).toEqual([1, 2, 3])
  })
})
