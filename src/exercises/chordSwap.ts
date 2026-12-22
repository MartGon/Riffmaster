import { barreOf, type ChordShape } from '../chords/chords'
import { chordHeard } from '../practice/matching'

/** A chord to choose, as fretted in standard tuning, lowest string first; -1 for a string not played. */
export interface SwapChord {
  id: string
  frets: number[]
}

export const CHORD_GROUPS: { name: string; chords: SwapChord[] }[] = [
  {
    name: 'Open chords',
    chords: [
      { id: 'A', frets: [-1, 0, 2, 2, 2, 0] },
      { id: 'Am', frets: [-1, 0, 2, 2, 1, 0] },
      { id: 'C', frets: [-1, 3, 2, 0, 1, 0] },
      { id: 'D', frets: [-1, -1, 0, 2, 3, 2] },
      { id: 'Dm', frets: [-1, -1, 0, 2, 3, 1] },
      { id: 'E', frets: [0, 2, 2, 1, 0, 0] },
      { id: 'Em', frets: [0, 2, 2, 0, 0, 0] },
      { id: 'G', frets: [3, 2, 0, 0, 0, 3] },
    ],
  },
  {
    name: 'Barre chords',
    chords: [
      { id: 'F', frets: [1, 3, 3, 2, 1, 1] },
      { id: 'Fm', frets: [1, 3, 3, 1, 1, 1] },
      { id: 'F♯m', frets: [2, 4, 4, 2, 2, 2] },
      { id: 'Gm', frets: [3, 5, 5, 3, 3, 3] },
      { id: 'B♭', frets: [-1, 1, 3, 3, 3, 1] },
      { id: 'B', frets: [-1, 2, 4, 4, 4, 2] },
      { id: 'Bm', frets: [-1, 2, 4, 4, 3, 2] },
      { id: 'Cm', frets: [-1, 3, 5, 5, 4, 3] },
      { id: 'C♯m', frets: [-1, 4, 6, 6, 5, 4] },
    ],
  },
  {
    name: 'Sevenths and more',
    chords: [
      { id: 'A7', frets: [-1, 0, 2, 0, 2, 0] },
      { id: 'Am7', frets: [-1, 0, 2, 0, 1, 0] },
      { id: 'B7', frets: [-1, 2, 1, 2, 0, 2] },
      { id: 'C7', frets: [-1, 3, 2, 3, 1, 0] },
      { id: 'Cmaj7', frets: [-1, 3, 2, 0, 0, 0] },
      { id: 'Cadd9', frets: [-1, 3, 2, 0, 3, 0] },
      { id: 'D7', frets: [-1, -1, 0, 2, 1, 2] },
      { id: 'Dsus4', frets: [-1, -1, 0, 2, 3, 3] },
      { id: 'E7', frets: [0, 2, 0, 1, 0, 0] },
      { id: 'Em7', frets: [0, 2, 0, 0, 0, 0] },
      { id: 'Fmaj7', frets: [-1, -1, 3, 2, 1, 0] },
      { id: 'G7', frets: [3, 2, 0, 0, 0, 1] },
    ],
  },
  {
    name: 'Power chords',
    chords: [
      { id: 'E5', frets: [0, 2, 2, -1, -1, -1] },
      { id: 'F5', frets: [1, 3, 3, -1, -1, -1] },
      { id: 'G5', frets: [3, 5, 5, -1, -1, -1] },
      { id: 'A5', frets: [-1, 0, 2, 2, -1, -1] },
      { id: 'B5', frets: [-1, 2, 4, 4, -1, -1] },
      { id: 'C5', frets: [-1, 3, 5, 5, -1, -1] },
      { id: 'D5', frets: [-1, 5, 7, 7, -1, -1] },
    ],
  },
]

const CHORDS = new Map(CHORD_GROUPS.flatMap((group) => group.chords.map((chord) => [chord.id, chord] as const)))

/** Tunings that keep the chord shapes: every string lowered alike, by `shift` semitones. */
export const SWAP_TUNINGS = [
  { id: 'standard', name: 'E standard', shift: 0 },
  { id: 'eb', name: 'E♭ standard', shift: -1 },
  { id: 'd', name: 'D standard', shift: -2 },
]

export const TIME_CHOICES = [30, 60, 120, 180, 300]
export const timeLabel = (seconds: number) => (seconds < 60 ? `${seconds} seconds` : seconds === 60 ? '1 minute' : `${seconds / 60} minutes`)

const OPEN = [40, 45, 50, 55, 59, 64]
const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
const pitchClass = (midi: number) => ((Math.round(midi) % 12) + 12) % 12

export const isChord = (id: unknown): id is string => typeof id === 'string' && CHORDS.has(id)

/** The pitches a chord sounds, low to high. */
export function chordPitches(id: string, tuning = 'standard'): number[] {
  const shift = SWAP_TUNINGS.find((item) => item.id === tuning)?.shift ?? 0
  return (CHORDS.get(id)?.frets ?? []).flatMap((fret, string) => (fret < 0 ? [] : [OPEN[string] + fret + shift]))
}

/** The chord as a diagram shows it. */
export function swapShape(id: string): ChordShape {
  const frets = CHORDS.get(id)?.frets ?? []
  return { name: id, frets, barre: barreOf(frets), source: 'played' }
}

const classesOf = (pitches: number[]) => new Set(pitches.map(pitchClass))

export interface ChordSwapSettings {
  chords: [string, string]
  seconds: number
  tuning: string
}

export const DEFAULT_SETTINGS: ChordSwapSettings = { chords: ['Am', 'C'], seconds: 60, tuning: 'standard' }

/** Strings struck this soon after a chord that counted are the rest of the same strum. */
const SAME_STRUM_SEC = 0.15
/** How long an attack may wait for the reading of its notes, which arrives a moment later. */
export const SOUND_WAIT_SEC = 0.4

/** An attack as the detector reports it; `present` is added to it a moment later. */
export interface SwapNote {
  timeSec: number
  present?: number[]
  legato?: boolean
}

export type Strum =
  /** A chord of the pair: the first one, or a change to the other. */
  | { kind: 'first' | 'swap'; chord: 0 | 1 }
  /** The same chord struck again. */
  | { kind: 'again'; chord: 0 | 1 }
  /** Neither chord in full; what the one waited for lacked, when most of it was there. */
  | { kind: 'unclear'; missing: string[] }

/**
 * The rules of one run, on the clock of the audio; knows nothing of the
 * microphone or the screen. A swap counts when the other chord of the pair
 * is heard with all its notes, so strumming one chord again adds nothing.
 */
export class ChordSwapGame {
  readonly pitches: [number[], number[]]
  readonly startSec: number
  readonly endSec: number
  swaps = 0
  unclear = 0
  /** The chord last heard, null before the first. */
  last: 0 | 1 | null = null
  private lastAt = Number.NEGATIVE_INFINITY
  /** Seconds each change took, by the chord changed to. */
  private readonly took: [number[], number[]] = [[], []]
  private readonly queue: SwapNote[] = []

  constructor(settings: ChordSwapSettings, startSec: number) {
    this.pitches = [chordPitches(settings.chords[0], settings.tuning), chordPitches(settings.chords[1], settings.tuning)]
    this.startSec = startSec
    this.endSec = startSec + settings.seconds
  }

  /** The chord to play next. Either may come first, but the first of the pair is asked for. */
  get wanted(): 0 | 1 {
    return this.last === 0 ? 1 : 0
  }

  hear(note: SwapNote): void {
    // A pitch that moves without an attack is a finger landing or lifting, not a strum.
    if (!note.legato && note.timeSec >= this.startSec && note.timeSec < this.endSec) this.queue.push(note)
  }

  /** Judges the attacks whose notes are known by now, in order. */
  settle(nowSec: number): Strum[] {
    const out: Strum[] = []
    while (this.queue.length > 0) {
      const note = this.queue[0]
      if (note.present === undefined && nowSec - note.timeSec < SOUND_WAIT_SEC) break
      this.queue.shift()
      const strum = note.present && this.judge(note.timeSec, note.present)
      if (strum) out.push(strum)
    }
    return out
  }

  /** Whether the time is up and the last strum within it has been judged. */
  finished(nowSec: number): boolean {
    return nowSec >= this.endSec + SOUND_WAIT_SEC && this.queue.length === 0
  }

  /** Whole-run seconds left, never below 0. */
  secondsLeft(nowSec: number): number {
    return Math.max(0, Math.min(this.endSec - this.startSec, this.endSec - nowSec))
  }

  result(settings: ChordSwapSettings, at: number): SwapResult {
    return {
      at,
      chords: settings.chords,
      seconds: settings.seconds,
      swaps: this.swaps,
      unclear: this.unclear,
      toFirst: average(this.took[0]),
      toSecond: average(this.took[1]),
    }
  }

  /**
   * Which chord of the pair sounded. When both seem to, it is the one with
   * more notes, as Am7 holds all of Am; or, with as many, the one more of
   * whose strings ring: a faint ghost note can complete the other.
   */
  private which(present: number[]): 0 | 1 | null {
    const [a, b] = this.pitches
    const heard = [chordHeard(a, present), chordHeard(b, present)]
    if (heard[0] && heard[1]) {
      const more = classesOf(a).size - classesOf(b).size
      if (more !== 0) return more > 0 ? 0 : 1
      const ringing = (pitches: number[]) => pitches.filter((midi) => present.includes(midi)).length / pitches.length
      return ringing(a) >= ringing(b) ? 0 : 1
    }
    return heard[0] ? 0 : heard[1] ? 1 : null
  }

  private judge(atSec: number, present: number[]): Strum | null {
    if (atSec - this.lastAt < SAME_STRUM_SEC) return null
    const chord = this.which(present)
    if (chord === null) {
      this.unclear++
      const heard = new Set(present.map(Math.round))
      const wanted = this.pitches[this.wanted]
      const all = classesOf(wanted)
      const there = classesOf(wanted.filter((midi) => heard.has(midi)))
      const missing = [...all].filter((item) => !there.has(item)).map((item) => NAMES[item])
      return { kind: 'unclear', missing: there.size * 2 > all.size ? missing : [] }
    }
    const before = this.last
    if (chord === before) return { kind: 'again', chord }
    if (before !== null) {
      this.swaps++
      this.took[chord].push(atSec - this.lastAt)
    }
    this.last = chord
    this.lastAt = atSec
    return { kind: before === null ? 'first' : 'swap', chord }
  }
}

const average = (values: number[]) => (values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null)

/** One finished run. */
export interface SwapResult {
  /** When it ended, which also tells results apart. */
  at: number
  chords: [string, string]
  seconds: number
  swaps: number
  /** Strums that were neither chord in full. */
  unclear: number
  /** Average seconds from one chord to the next, by the chord changed to; null with no such change. */
  toFirst: number | null
  toSecond: number | null
}

/** Swaps per minute, so that runs of any length compare. */
export const perMinute = (result: Pick<SwapResult, 'swaps' | 'seconds'>) => (result.swaps * 60) / result.seconds
/** As shown: a whole number, or with a half when a longer run makes one. */
export const rateLabel = (rate: number) => String(Math.round(rate * 2) / 2)

/** The same for both orders of a pair. */
export const pairKey = (chords: readonly [string, string]) => [...chords].sort().join('|')

/** Two chords can be told apart by ear when they do not have exactly the same notes. */
export function canSwap([a, b]: readonly [string, string]): boolean {
  const one = classesOf(chordPitches(a))
  const other = classesOf(chordPitches(b))
  return one.size !== other.size || [...one].some((item) => !other.has(item))
}

export const resultsFor = (results: SwapResult[], chords: readonly [string, string]) => results.filter((result) => pairKey(result.chords) === pairKey(chords))

export interface PairProgress {
  chords: [string, string]
  runs: number
  first: number
  latest: number
  best: number
}

/** How each pair has gone, the most recently played first. `results` is oldest first. */
export function pairProgress(results: SwapResult[]): PairProgress[] {
  const pairs = new Map<string, PairProgress>()
  for (const result of results) {
    const key = pairKey(result.chords)
    const rate = perMinute(result)
    const known = pairs.get(key)
    pairs.delete(key)
    pairs.set(key, {
      chords: result.chords,
      runs: (known?.runs ?? 0) + 1,
      first: known?.first ?? rate,
      latest: rate,
      best: Math.max(known?.best ?? 0, rate),
    })
  }
  return [...pairs.values()].reverse()
}

const KEY = 'riffmaster.chordSwap'
/** Far more than anyone reads back, and still small to store. */
const MAX_RESULTS = 2000

export interface ChordSwapStore {
  settings: ChordSwapSettings
  /** Oldest first. */
  results: SwapResult[]
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const amount = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null)

const cleanPair = (value: unknown): [string, string] | null =>
  Array.isArray(value) && value.length === 2 && isChord(value[0]) && isChord(value[1]) && canSwap([value[0], value[1]]) ? [value[0], value[1]] : null

/** Results as stored or in a backup, leaving out what is malformed. */
export function cleanResults(value: unknown): SwapResult[] {
  if (!Array.isArray(value)) return []
  return mergeResults(
    [],
    value.flatMap((item): SwapResult[] => {
      if (!isObject(item)) return []
      const chords = cleanPair(item.chords)
      const at = amount(item.at)
      const seconds = amount(item.seconds)
      const swaps = amount(item.swaps)
      if (!chords || at === null || !seconds || swaps === null) return []
      return [{ at, chords, seconds, swaps, unclear: amount(item.unclear) ?? 0, toFirst: amount(item.toFirst), toSecond: amount(item.toSecond) }]
    }),
  )
}

/** Both sets of results with none twice, oldest first. */
export function mergeResults(a: SwapResult[], b: SwapResult[]): SwapResult[] {
  const byTime = new Map([...a, ...b].map((result) => [result.at, result]))
  return [...byTime.values()].sort((one, other) => one.at - other.at).slice(-MAX_RESULTS)
}

export function loadChordSwap(): ChordSwapStore {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    const saved = isObject(stored) && isObject(stored.settings) ? stored.settings : {}
    return {
      settings: {
        chords: cleanPair(saved.chords) ?? DEFAULT_SETTINGS.chords,
        seconds: TIME_CHOICES.find((item) => item === saved.seconds) ?? DEFAULT_SETTINGS.seconds,
        tuning: SWAP_TUNINGS.find((item) => item.id === saved.tuning)?.id ?? DEFAULT_SETTINGS.tuning,
      },
      results: cleanResults(isObject(stored) ? stored.results : null),
    }
  } catch {
    return { settings: { ...DEFAULT_SETTINGS }, results: [] }
  }
}

/** Keeps the store. Returns whether it could be written. */
export function saveChordSwap(store: ChordSwapStore): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(store))
    return true
  } catch {
    // Without storage the results last for this visit only.
    return false
  }
}
