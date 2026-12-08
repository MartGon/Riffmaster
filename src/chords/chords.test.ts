import * as alphaTab from '@coderline/alphatab'
import { describe, expect, it } from 'vitest'
import { buildExercise, EXERCISES } from '../exercises/catalogue'
import { barreOf, chordName, diagramFrets, nextPlaceOf, placeAt, trackChords } from './chords'

// The app's type settings have no Node types, so the file system is reached
// through a plain dynamic import.
const fsModule = 'node:fs'
const { existsSync, readFileSync } = (await import(/* @vite-ignore */ fsModule)) as {
  existsSync(path: URL): boolean
  readFileSync(path: URL): Uint8Array
}

/** Standard tuning, lowest string first. */
const E = [40, 45, 50, 55, 59, 64]
/** The pitches of a shape given as frets from the lowest string; -1 leaves a string out. */
const play = (frets: number[]) => frets.flatMap((fret, string) => (fret < 0 ? [] : [E[string] + fret]))

/** A score with the tick lookup the player would make for it. */
function prepared(data: Uint8Array) {
  const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(data)
  const generator = new alphaTab.midi.MidiFileGenerator(
    score,
    new alphaTab.Settings(),
    new alphaTab.midi.AlphaSynthMidiFileHandler(new alphaTab.midi.MidiFile()),
  )
  generator.generate()
  return { score, lookup: generator.tickLookup }
}

describe('chordName', () => {
  it('names the open chords', () => {
    expect(chordName(play([0, 2, 2, 1, 0, 0]))).toBe('E')
    expect(chordName(play([-1, 0, 2, 2, 1, 0]))).toBe('Am')
    expect(chordName(play([3, 2, 0, 0, 0, 3]))).toBe('G')
    expect(chordName(play([-1, 3, 2, 0, 1, 0]))).toBe('C')
    expect(chordName(play([-1, -1, 0, 2, 3, 1]))).toBe('Dm')
    expect(chordName(play([-1, 2, 1, 2, 0, 2]))).toBe('B7')
    expect(chordName(play([1, 3, 3, 2, 1, 1]))).toBe('F')
    expect(chordName(play([-1, 1, 3, 3, 3, 1]))).toBe('B♭')
  })

  it('names power chords, sevenths, suspensions and slash chords', () => {
    expect(chordName(play([3, 5, 5, -1, -1, -1]))).toBe('G5')
    expect(chordName(play([-1, 2, 4, -1, -1, -1]))).toBe('B5')
    expect(chordName(play([-1, 0, 2, 0, 1, 0]))).toBe('Am7')
    expect(chordName(play([-1, -1, 0, 2, 3, 3]))).toBe('Dsus4')
    expect(chordName(play([-1, 3, 2, 0, 0, 0]))).toBe('Cmaj7')
    expect(chordName(play([0, 3, 2, 0, 1, 0]))).toBe('C/E')
    // A seventh chord may leave out its fifth.
    expect(chordName(play([-1, 0, 2, 0, 2, -1]))).toBe('A7')
    // E7♯9, the "Hendrix chord".
    expect(chordName(play([0, 7, 6, 7, 8, -1]))).toBe('E7♯9')
  })

  it('names nothing it does not know, or a single note', () => {
    expect(chordName([40])).toBeNull()
    expect(chordName([40, 52])).toBeNull()
    expect(chordName([40, 41, 42])).toBeNull()
    expect(chordName([])).toBeNull()
  })
})

describe('diagrams', () => {
  it('finds a barre across the strings', () => {
    expect(barreOf([1, 3, 3, 2, 1, 1])).toEqual({ fret: 1, from: 0 })
    expect(barreOf([-1, 1, 3, 3, 3, 1])).toEqual({ fret: 1, from: 1 })
    expect(barreOf([-1, 3, 2, 0, 1, 0])).toBeNull()
    expect(barreOf([3, 2, 0, 0, 0, 3])).toBeNull()
  })

  it('draws an open chord from the nut and a high one from its lowest fret', () => {
    expect(diagramFrets([-1, 0, 2, 2, 1, 0])).toEqual({ first: 1, count: 4 })
    expect(diagramFrets([5, 7, 7, 6, 5, 5])).toEqual({ first: 5, count: 4 })
    expect(diagramFrets([0, 7, 6, 7, 8, -1])).toEqual({ first: 6, count: 4 })
    expect(diagramFrets([3, 5, 5, -1, -1, -1])).toEqual({ first: 3, count: 4 })
  })
})

describe('trackChords', () => {
  it("uses the chords a file names, with the file's diagrams", () => {
    const item = EXERCISES.find((exercise) => exercise.id === 'chord-changes')!
    const built = buildExercise(item, { chords: '5' }) // C – Am – F – G
    const { score, lookup } = prepared(built.data)
    const { chords, places } = trackChords(lookup, score.tracks[0])
    expect(chords.map((chord) => chord.name)).toEqual(['C', 'Am', 'F', 'G'])
    expect(chords.every((chord) => chord.source === 'file')).toBe(true)
    expect(chords[0].frets).toEqual([-1, 3, 2, 0, 1, 0])
    expect(chords[2].barre).toEqual({ fret: 1, from: 0 })
    // Twice through, a bar each; neighbouring beats of one chord are one place.
    expect(places.map((place) => chords[place.chord].name)).toEqual(['C', 'Am', 'F', 'G', 'C', 'Am', 'F', 'G'])
    expect(places.map((place) => place.bar)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  })

  it('finds the place being played and the next time a chord comes', () => {
    const places = [
      { chord: 0, tick: 0, end: 3840, bar: 0 },
      { chord: 1, tick: 3840, end: 7680, bar: 1 },
      { chord: 0, tick: 7680, end: 11520, bar: 2 },
    ]
    expect(placeAt(places, 0)).toBe(0)
    expect(placeAt(places, 5000)).toBe(1)
    // A chord lingers a bar after it ends, then nothing is being played.
    expect(placeAt(places, 14000)).toBe(2)
    expect(placeAt(places, 16000)).toBe(-1)
    expect(placeAt([], 100)).toBe(-1)
    expect(nextPlaceOf(places, 0, 100)?.tick).toBe(7680)
    expect(nextPlaceOf(places, 0, 9000)?.tick).toBe(0)
    expect(nextPlaceOf(places, 5, 0)).toBeNull()
  })

  const file = new URL('../../samples/californication.gp', import.meta.url)
  it.skipIf(!existsSync(file))('works the chords of a song out from its notes', () => {
    const { score, lookup } = prepared(new Uint8Array(readFileSync(file)))
    for (const track of score.tracks) {
      const { chords, places } = trackChords(lookup, track)
      const names = chords.map((chord) => chord.name)
      console.log(`${track.name}: ${names.join(' ')} (${places.length} places)`)
      for (const chord of chords) expect(chord.frets).toHaveLength(track.staves[0].tuning.length)
      for (let i = 1; i < places.length; i++) expect(places[i].tick).toBeGreaterThan(places[i - 1].tick)
    }
  })
})
