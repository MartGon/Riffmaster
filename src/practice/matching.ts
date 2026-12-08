/** A note the tab expects, at a time on the song's own clock. */
export interface ExpectedNote {
  /** Time in milliseconds from the start of the song, at the current playback speed. */
  timeMs: number
  /** MIDI pitches sounding together on this beat. */
  midi: number[]
}

/** A note heard through the microphone, on the same clock but before latency correction. */
export interface PlayedNote {
  timeMs: number
  /**
   * MIDI pitches the note could be, the most likely first. Usually one; a
   * second appears when the detector could not tell the octave apart.
   */
  midi: number[]
  /** Every note whose sound shows just after the attack (see presentNotes); needed to score chords. */
  present?: number[]
}

export type NoteGrade = 'onTime' | 'early' | 'late' | 'missed' | 'unscored'

export interface NoteResult {
  grade: NoteGrade
  /** Milliseconds late (positive) or early (negative); null unless the note was matched. */
  offsetMs: number | null
}

export interface MatchOptions {
  /** How far, in semitones, a played pitch may be from the written one. */
  pitchTolerance: number
  /** Notes further than this from their expected time do not count as played. */
  windowMs: number
  /** Notes closer than this to their expected time count as on time. */
  onTimeMs: number
  /** Timing only: any attack counts as the note due, whatever its pitch. */
  rhythm?: boolean
}

const defaultMatchOptions: MatchOptions = {
  pitchTolerance: 0.6,
  windowMs: 150,
  onTimeMs: 50,
}

/** What practice listens for: the notes and their timing, or the timing alone. */
export type ListenFor = 'notes' | 'rhythm'

/** How strictly timing is judged in practice. */
export type TimingLeeway = 'strict' | 'normal' | 'relaxed' | 'loose'

export const TIMING_LEEWAYS: { id: TimingLeeway; label: string; onTimeMs: number; windowMs: number }[] = [
  { id: 'strict', label: 'Strict (±30 ms)', onTimeMs: 30, windowMs: 120 },
  { id: 'normal', label: 'Normal (±50 ms)', onTimeMs: 50, windowMs: 150 },
  { id: 'relaxed', label: 'Relaxed (±80 ms)', onTimeMs: 80, windowMs: 200 },
  { id: 'loose', label: 'Loose (±120 ms)', onTimeMs: 120, windowMs: 260 },
]

/**
 * Matching options for a leeway. A note within `onTimeMs` of the beat is on
 * time; one within `windowMs` counts as played, early or late; further away
 * it counts as missed.
 */
export function matchOptionsFor(leeway: TimingLeeway, listen: ListenFor = 'notes'): MatchOptions {
  const preset = TIMING_LEEWAYS.find((item) => item.id === leeway) ?? TIMING_LEEWAYS[1]
  return { ...defaultMatchOptions, onTimeMs: preset.onTimeMs, windowMs: preset.windowMs, rhythm: listen === 'rhythm' }
}

/** Longest a strum takes from its first string to its last (as STRUM_SEC in the detector). */
const STRUM_MS = 100

/** Single notes and chords are scored; a beat with no notes is not. */
export function isScored(note: ExpectedNote): boolean {
  return note.midi.length > 0
}

/** A beat with several notes sounding together. */
function isChord(note: ExpectedNote): boolean {
  return new Set(note.midi).size > 1
}

/**
 * Whether a chord was played: every pitch class it has (C, E and G for C
 * major) must sound at one of the octaves the tab writes it in. A doubled
 * note left out, such as a muted string, does not matter; a missing or
 * different harmony does, so A minor does not pass for C major although they
 * share two notes.
 */
export function chordHeard(chord: number[], present: number[] | undefined): boolean {
  if (!present) return false
  const heard = new Set(present.map(Math.round))
  const classes = new Map<number, boolean>()
  for (const midi of chord) {
    const pitchClass = ((Math.round(midi) % 12) + 12) % 12
    classes.set(pitchClass, (classes.get(pitchClass) ?? false) || heard.has(Math.round(midi)))
  }
  return [...classes.values()].every(Boolean)
}

/**
 * Whether a played note can be the given beat: its pitch for a single note,
 * the whole chord for a chord, and anything at all when only timing counts.
 */
function fits(note: ExpectedNote, played: PlayedNote, tolerance: number, rhythm = false): boolean {
  if (rhythm) return true
  if (isChord(note)) return chordHeard(note.midi, played.present)
  return pitchMatches(played.midi, note.midi[0], tolerance)
}

/** Whether any of the pitches a played note could be is the written one. */
export function pitchMatches(played: number[], written: number, tolerance: number): boolean {
  return played.some((midi) => Math.abs(midi - written) <= tolerance)
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

export interface LatencyEstimate {
  latencyMs: number
  /** How many played notes agreed with this estimate. */
  support: number
  /** Another delay, a note or so away, fits almost as well, as on a line repeating one pitch. */
  ambiguous: boolean
}

/**
 * Finds the delay between the tab and what the microphone heard, from the
 * playing itself. Every pairing of a played note with a same-pitch expected
 * note votes for the delay that would line them up; the true delay collects
 * votes from all correctly played notes, while wrong pairings scatter.
 */
export function estimateLatency(
  expected: ExpectedNote[],
  played: PlayedNote[],
  options: {
    minMs?: number
    maxMs?: number
    pitchTolerance?: number
    /**
     * A delay known from before (measured, or learned from the last take).
     * Used only to choose between candidates that fit equally well, which
     * happens on lines that repeat one pitch at a steady rate: there the
     * true delay and the delay one note earlier or later look the same.
     */
    preferMs?: number
    /**
     * Pairs every played note with every expected one, whatever the pitch:
     * for timing-only practice, where the pitch may not be heard at all. On
     * a steady rhythm the delays a note apart fit as well, so `preferMs`
     * matters more.
     */
    anyPitch?: boolean
  } = {},
): LatencyEstimate | null {
  const minMs = options.minMs ?? -150
  const maxMs = options.maxMs ?? 800
  const tolerance = options.pitchTolerance ?? defaultMatchOptions.pitchTolerance
  const binMs = 10
  const bins = new Array<number>(Math.ceil((maxMs - minMs) / binMs) + 1).fill(0)
  const votes: number[] = []
  /** Which played notes voted in each bin. */
  const voters = bins.map(() => new Set<number>())

  const scored = expected.filter(isScored)
  let first = 0
  for (const [playedIndex, note] of played.entries()) {
    while (first < scored.length && scored[first].timeMs < note.timeMs - maxMs) first++
    for (let i = first; i < scored.length; i++) {
      const delay = note.timeMs - scored[i].timeMs
      if (delay < minMs) break
      // A chord's attack is heard on one of its notes.
      if (!options.anyPitch && !scored[i].midi.some((midi) => pitchMatches(note.midi, midi, tolerance))) continue
      votes.push(delay)
      const bin = Math.floor((delay - minMs) / binMs)
      bins[bin]++
      voters[bin].add(playedIndex)
    }
  }
  if (votes.length < 3) return null

  // Find the densest 30 ms stretch, then take the median of the votes around it.
  const density = bins.map((count, i) => (bins[i - 1] ?? 0) + count + (bins[i + 1] ?? 0))
  const bestCount = Math.max(...density)
  // With a delay known from before, stretches within a vote or so of the
  // best are treated as equally plausible and the one nearest that delay
  // wins. Without one, the most votes win, and an exact tie goes to the
  // smallest delay that is not negative, since sound cannot arrive early.
  const slack = options.preferMs === undefined ? 0 : Math.max(1, Math.round(bestCount * 0.05))
  const centreOf = (i: number) => minMs + (i + 0.5) * binMs
  const rank = (i: number) => {
    const ms = centreOf(i)
    if (options.preferMs !== undefined) return Math.abs(ms - options.preferMs)
    return ms >= -binMs ? ms : 10_000 - ms
  }
  let best = -1
  for (let i = 0; i < density.length; i++) {
    if (density[i] < bestCount - slack) continue
    if (best < 0 || rank(i) < rank(best) || (rank(i) === rank(best) && density[i] > density[best])) {
      best = i
    }
  }
  // Settle on the fullest bin of that stretch.
  while (density[best + 1] > density[best]) best++
  while (density[best - 1] > density[best]) best--
  const centre = centreOf(best)
  const near = votes.filter((delay) => Math.abs(delay - centre) <= 40)
  if (near.length < 3) return null
  // A rival delay matters only if the same notes fit it. Different notes at
  // two delays are a player with a real habit, not a doubt about the delay.
  const around = (i: number) => new Set([...(voters[i - 1] ?? []), ...voters[i], ...(voters[i + 1] ?? [])])
  const atBest = around(best)
  const ambiguous = density.some((count, i) => {
    if (Math.abs(i - best) <= 6 || count < bestCount * 0.85) return false
    return [...around(i)].filter((note) => atBest.has(note)).length >= atBest.size * 0.85
  })
  return { latencyMs: median(near), support: near.length, ambiguous }
}

/**
 * Pairs each expected note with the played note that best fits it, after
 * shifting the played notes by the latency. Closest pairs are matched first
 * and every played note is used at most once.
 */
export function matchNotes(
  expected: ExpectedNote[],
  played: PlayedNote[],
  latencyMs: number,
  options: MatchOptions = defaultMatchOptions,
): { results: NoteResult[]; extraNotes: number; usedPlayed: Set<number> } {
  const results: NoteResult[] = expected.map((note) => ({
    grade: isScored(note) ? 'missed' : 'unscored',
    offsetMs: null,
  }))
  const tolerance = options.pitchTolerance
  // A chord played wrong still made an attack, usually on one of its notes:
  // that attack is set aside for it (`reserve`), so it cannot count as a
  // nearby single note that was never played. The chord stays missed.
  const pairs: { e: number; p: number; offset: number; reserve: boolean }[] = []
  let first = 0
  for (let e = 0; e < expected.length; e++) {
    const note = expected[e]
    const target = note.timeMs + latencyMs
    while (first < played.length && played[first].timeMs < target - options.windowMs) first++
    for (let p = first; p < played.length; p++) {
      const offset = played[p].timeMs - target
      if (offset > options.windowMs) break
      if (fits(note, played[p], tolerance, options.rhythm)) pairs.push({ e, p, offset, reserve: false })
      else if (isChord(note) && note.midi.some((midi) => pitchMatches(played[p].midi, midi, tolerance))) {
        pairs.push({ e, p, offset, reserve: true })
      }
    }
  }
  // Closest first; of two equally close, a real match first. A chord that
  // set an attack aside can still be matched by a closer look at another.
  pairs.sort((a, b) => Math.abs(a.offset) - Math.abs(b.offset) || Number(a.reserve) - Number(b.reserve))
  const usedPlayed = new Set<number>()
  const reserved = new Set<number>()
  for (const { e, p, offset, reserve } of pairs) {
    if (usedPlayed.has(p)) continue
    if (results[e].offsetMs !== null) continue
    if (reserve) {
      if (reserved.has(e)) continue
      reserved.add(e)
      usedPlayed.add(p)
      continue
    }
    usedPlayed.add(p)
    results[e] = {
      grade: Math.abs(offset) <= options.onTimeMs ? 'onTime' : offset < 0 ? 'early' : 'late',
      offsetMs: offset,
    }
  }
  // A slow strum can be heard as several attacks, one per string or two.
  // Those after a chord's own attack, on notes of the chord (on any string
  // when only timing counts), belong to it and are not wrong extra notes.
  results.forEach((result, e) => {
    if (result.offsetMs === null || !isChord(expected[e])) return
    const at = expected[e].timeMs + latencyMs + result.offsetMs
    for (let p = 0; p < played.length; p++) {
      if (usedPlayed.has(p) || played[p].timeMs <= at || played[p].timeMs > at + STRUM_MS) continue
      if (options.rhythm || expected[e].midi.some((midi) => pitchMatches(played[p].midi, midi, tolerance))) usedPlayed.add(p)
    }
  })
  return { results, extraNotes: played.length - usedPlayed.size, usedPlayed }
}

/**
 * Matches `expected`, with the notes of an unscored run-up taking part: they
 * claim what was played for them, so a run-up note cannot pass for a nearby
 * scored note that was never played. Results are those of `expected` only.
 * What was heard during the run-up, right or wrong, is not an extra note.
 */
export function matchAfterRunUp(
  expected: ExpectedNote[],
  runUp: ExpectedNote[],
  played: PlayedNote[],
  latencyMs: number,
  options: MatchOptions = defaultMatchOptions,
): { results: NoteResult[]; extraNotes: number; usedPlayed: Set<number> } {
  if (runUp.length === 0) return matchNotes(expected, played, latencyMs, options)
  const all = [
    ...expected.map((note) => ({ note, scored: true })),
    ...runUp.map((note) => ({ note, scored: false })),
  ].sort((a, b) => a.note.timeMs - b.note.timeMs)
  const { results, usedPlayed } = matchNotes(all.map((entry) => entry.note), played, latencyMs, options)
  const distance = (notes: ExpectedNote[], at: number) =>
    notes.reduce((nearest, note) => Math.min(nearest, Math.abs(note.timeMs - at)), Number.POSITIVE_INFINITY)
  played.forEach((note, index) => {
    if (usedPlayed.has(index)) return
    const at = note.timeMs - latencyMs
    const toRunUp = distance(runUp, at)
    if (toRunUp <= options.windowMs && toRunUp < distance(expected, at)) usedPlayed.add(index)
  })
  return {
    results: results.filter((_, index) => all[index].scored),
    extraNotes: played.length - usedPlayed.size,
    usedPlayed,
  }
}

export interface PracticeSummary {
  /** Notes and chords that were scored, inside the played section. */
  scored: number
  hit: number
  onTime: number
  early: number
  late: number
  missed: number
  /** Beats left out of the score; none since chords are scored, kept for older takes. */
  unscored: number
  /** Played notes that matched nothing in the tab. */
  extraNotes: number
  /** Share of scored notes that were played, from 0 to 1. */
  accuracy: number
  /** Typical distance from the beat in milliseconds, among played notes. */
  typicalOffsetMs: number | null
  /** Median offset: positive means the playing sits behind the beat. Only meaningful with a measured latency. */
  biasMs: number | null
}

export function summarize(results: NoteResult[], extraNotes: number): PracticeSummary {
  const count = (grade: NoteGrade) => results.filter((r) => r.grade === grade).length
  const onTime = count('onTime')
  const early = count('early')
  const late = count('late')
  const missed = count('missed')
  const hit = onTime + early + late
  const scored = hit + missed
  const offsets = results.flatMap((r) => (r.offsetMs === null ? [] : [r.offsetMs]))
  return {
    scored,
    hit,
    onTime,
    early,
    late,
    missed,
    unscored: count('unscored'),
    extraNotes,
    accuracy: scored > 0 ? hit / scored : 0,
    typicalOffsetMs: offsets.length > 0 ? median(offsets.map(Math.abs)) : null,
    biasMs: offsets.length > 0 ? median(offsets) : null,
  }
}
