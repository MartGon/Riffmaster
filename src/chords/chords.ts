import type * as alphaTab from '@coderline/alphatab'

/**
 * The chords of a track, for diagrams above the tab. A file may name its
 * chords and give their diagrams; most tabs do not, and then the chords are
 * worked out from the notes: every beat that sounds two or more strings
 * together and makes a chord that has a name.
 */

type TickLookup = NonNullable<alphaTab.AlphaTabApi['tickCache']>

/** Chord names as guitarists write them: the sharps and flats usually seen in keys. */
const ROOTS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']

/** Chord kinds by the notes above the root, in semitones; the simplest first, as a tie goes to it. */
const KINDS: [string, number[]][] = [
  ['', [0, 4, 7]],
  ['m', [0, 3, 7]],
  ['5', [0, 7]],
  ['7', [0, 4, 7, 10]],
  ['m7', [0, 3, 7, 10]],
  ['maj7', [0, 4, 7, 11]],
  ['sus4', [0, 5, 7]],
  ['sus2', [0, 2, 7]],
  ['6', [0, 4, 7, 9]],
  ['m6', [0, 3, 7, 9]],
  ['add9', [0, 2, 4, 7]],
  ['m(add9)', [0, 2, 3, 7]],
  ['7sus4', [0, 5, 7, 10]],
  ['9', [0, 2, 4, 7, 10]],
  ['m9', [0, 2, 3, 7, 10]],
  ['maj9', [0, 2, 4, 7, 11]],
  ['7♯9', [0, 3, 4, 7, 10]],
  ['dim', [0, 3, 6]],
  ['m7♭5', [0, 3, 6, 10]],
  ['dim7', [0, 3, 6, 9]],
  ['aug', [0, 4, 8]],
]

const sameSet = (a: number[], b: number[]) => a.length === b.length && a.every((value) => b.includes(value))

/** The kind of chord the intervals above a root make, if any. A chord of four notes or more may leave its fifth out. */
function kindOf(intervals: number[]): string | null {
  for (const [name, notes] of KINDS) if (sameSet(intervals, notes)) return name
  if (intervals.length >= 3 && !intervals.includes(7)) {
    for (const [name, notes] of KINDS) {
      if (notes.length >= 4 && notes.includes(7) && sameSet(intervals, notes.filter((note) => note !== 7))) return name
    }
  }
  return null
}

/**
 * The name of the chord some pitches (MIDI numbers) make, such as "Am",
 * "G5" or "C/E" when a note other than the root is lowest. Null when they
 * make no chord this knows, or are a single note.
 */
export function chordName(pitches: number[]): string | null {
  if (pitches.length === 0) return null
  const classes = [...new Set(pitches.map((pitch) => ((Math.round(pitch) % 12) + 12) % 12))]
  if (classes.length < 2) return null
  const bass = ((Math.round(Math.min(...pitches)) % 12) + 12) % 12
  // The lowest note as the root first; then the others, as an inversion.
  for (const root of [bass, ...classes.filter((pitchClass) => pitchClass !== bass)]) {
    const kind = kindOf(classes.map((pitchClass) => (pitchClass - root + 12) % 12))
    if (kind === null) continue
    // An inverted power chord is two notes a fourth apart, too thin to name.
    if (root !== bass && kind === '5') continue
    return root === bass ? `${ROOTS[root]}${kind}` : `${ROOTS[root]}${kind}/${ROOTS[bass]}`
  }
  return null
}

/** One chord as a diagram shows it. */
export interface ChordShape {
  name: string
  /** Fret on each string from the lowest, as played (capo frets not counted); -1 for a string not played. */
  frets: number[]
  /** A finger laid across several strings: its fret, and the lowest string it covers (from 0). */
  barre: { fret: number; from: number } | null
  /** Named in the file, or worked out from the notes. */
  source: 'file' | 'played'
}

/** Where the track plays a chord, in playback ticks with repeats played out. */
export interface ChordPlace {
  /** Index into `TrackChords.chords`. */
  chord: number
  tick: number
  /** Where the chord's last beat ends. */
  end: number
  /** Bar it starts in, counted from 0. */
  bar: number
}

export interface TrackChords {
  /** Each chord once, in the order they first come. */
  chords: ChordShape[]
  /** Every time one is played, in playback order. Neighbouring beats of the same chord are one place. */
  places: ChordPlace[]
}

/**
 * A barre: the lowest fret pressed, held down on the top string and at least
 * one other, with every string between them played at that fret or higher.
 */
export function barreOf(frets: number[]): { fret: number; from: number } | null {
  const pressed = frets.filter((fret) => fret > 0)
  if (pressed.length < 3) return null
  const lowest = Math.min(...pressed)
  const top = frets.length - 1
  if (frets[top] !== lowest) return null
  let from = top
  for (let string = top - 1; string >= 0; string--) {
    if (frets[string] < lowest) break
    if (frets[string] === lowest) from = string
  }
  return from < top ? { fret: lowest, from } : null
}

/** The frets a diagram shows: from the nut for an open position, else from the lowest fret pressed. */
export function diagramFrets(frets: number[]): { first: number; count: number } {
  const pressed = frets.filter((fret) => fret > 0)
  if (pressed.length === 0) return { first: 1, count: 4 }
  const low = Math.min(...pressed)
  const high = Math.max(...pressed)
  const first = high <= 4 ? 1 : low
  return { first, count: Math.max(4, high - first + 1) }
}

/** A beat's notes merged with any other voice's at the same moment. */
interface Moment {
  tick: number
  end: number
  bar: number
  notes: alphaTab.model.Note[]
  named: alphaTab.model.Chord | null
}

/** The chord a set of notes on a stringed staff makes, as a shape; null when it makes none. */
function shapeOfNotes(notes: alphaTab.model.Note[], tuning: number[]): ChordShape | null {
  const strings = tuning.length
  const frets = new Array<number>(strings).fill(-1)
  const pitches: number[] = []
  for (const note of notes) {
    if (note.string < 1 || note.string > strings) continue
    // A muted string is not part of the chord; its x is shown as for a string not played.
    if (note.isDead) continue
    frets[note.string - 1] = note.fret
    pitches.push(tuning[strings - note.string] + note.fret)
  }
  if (pitches.length < 2) return null
  const name = chordName(pitches)
  return name === null ? null : { name, frets, barre: barreOf(frets), source: 'played' }
}

/** The diagram a file gives a chord, when it gives one with a fret for each string. */
function shapeOfNamed(chord: alphaTab.model.Chord, strings: number): ChordShape | null {
  if (chord.strings.length !== strings) return null
  // Files list the highest string first.
  const frets = [...chord.strings].reverse().map((fret) => (fret >= 0 ? fret : -1))
  if (frets.every((fret) => fret < 0)) return null
  const named = chord.barreFrets.length > 0 ? Math.min(...chord.barreFrets) : null
  const barre = named !== null ? (barreOf(frets)?.fret === named ? barreOf(frets) : null) : barreOf(frets)
  return { name: chord.name, frets, barre, source: 'file' }
}

/**
 * The chords of one track, in playback order. When the file names chords
 * on the track, those are used, with the file's diagrams (or, without one,
 * the shape played there); otherwise they are worked out from the notes.
 */
export function trackChords(lookup: TickLookup, track: alphaTab.model.Track): TrackChords {
  const staff = track.staves[0]
  const empty: TrackChords = { chords: [], places: [] }
  if (!staff || staff.isPercussion || !staff.isStringed || staff.tuning.length === 0) return empty
  const tuning = staff.tuning
  const moments = new Map<number, Moment>()
  const seen = new Set<string>()
  let fileNamesChords = false
  for (const bar of lookup.masterBars) {
    for (let slice = bar.firstBeat; slice; slice = slice.nextBeat) {
      for (const item of slice.highlightedBeats) {
        const beat = item.beat
        if (beat.voice.bar.staff !== staff) continue
        const tick = bar.start + item.playbackStart
        const key = `${beat.id}:${tick}`
        if (seen.has(key)) continue
        seen.add(key)
        if (beat.graceType !== 0) continue
        const named = beat.hasChord ? beat.chord : null
        if (named) fileNamesChords = true
        const struck = beat.isRest ? [] : beat.notes.filter((note) => !note.isTieDestination)
        if (struck.length === 0 && !named) continue
        const moment = moments.get(tick) ?? { tick, end: tick, bar: beat.voice.bar.index, notes: [], named: null }
        moment.notes.push(...struck)
        moment.named ??= named
        moment.end = Math.max(moment.end, tick + beat.playbackDuration)
        moments.set(tick, moment)
      }
      if (slice === bar.lastBeat) break
    }
  }

  const chords: ChordShape[] = []
  const byKey = new Map<string, number>()
  const places: ChordPlace[] = []
  const add = (shape: ChordShape, moment: Moment) => {
    const key = `${shape.name}|${shape.frets.join(',')}`
    let index = byKey.get(key)
    if (index === undefined) {
      index = chords.length
      chords.push(shape)
      byKey.set(key, index)
    }
    const last = places[places.length - 1]
    if (last && last.chord === index && last.end >= moment.tick) last.end = Math.max(last.end, moment.end)
    else places.push({ chord: index, tick: moment.tick, end: moment.end, bar: moment.bar })
  }
  for (const moment of [...moments.values()].sort((a, b) => a.tick - b.tick)) {
    if (fileNamesChords) {
      if (!moment.named) {
        // The named chord goes on while its notes do.
        const last = places[places.length - 1]
        if (last && last.end >= moment.tick) last.end = Math.max(last.end, moment.end)
        continue
      }
      const played = shapeOfNotes(moment.notes, tuning)
      const shape = shapeOfNamed(moment.named, tuning.length) ?? {
        name: moment.named.name,
        frets: played?.frets ?? new Array<number>(tuning.length).fill(-1),
        barre: played?.barre ?? null,
        source: 'file' as const,
      }
      if (shape.name) add(shape, moment)
      continue
    }
    const shape = shapeOfNotes(moment.notes, tuning)
    if (shape) add(shape, moment)
  }
  return { chords, places }
}

/** Ticks a chord still counts as being played after its last beat ends: a bar of 4/4. */
const LINGER = 3840

/**
 * The place being played at a tick: the last chord begun at or before it,
 * unless that ended well before. -1 when there is none.
 */
export function placeAt(places: ChordPlace[], tick: number): number {
  let low = 0
  let high = places.length - 1
  let found = -1
  while (low <= high) {
    const middle = (low + high) >> 1
    if (places[middle].tick <= tick) {
      found = middle
      low = middle + 1
    } else high = middle - 1
  }
  return found >= 0 && tick < places[found].end + LINGER ? found : -1
}

/** The next place a chord is played after a tick, going round to the start; null when it is never played. */
export function nextPlaceOf(places: ChordPlace[], chord: number, tick: number): ChordPlace | null {
  return places.find((place) => place.chord === chord && place.tick > tick) ?? places.find((place) => place.chord === chord) ?? null
}
