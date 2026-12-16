import * as alphaTab from '@coderline/alphatab'
import { describe, expect, it } from 'vitest'
import { applySounds, cleanSounds, GM_SOUNDS, SOUND_GROUPS } from './sounds'

const TEX = `
\\track "Guitar" \\instrument 26
:4 3.3 5.3 7.3 5.3 |
\\track "Bass" \\instrument 34
:4 3.4 3.4 3.4 3.4 |
\\track "Drums"
\\instrument percussion
\\articulation defaults
:4 (KickHit) (SnareHit) (KickHit) (SnareHit) |
`

function load() {
  const settings = new alphaTab.Settings()
  const importer = new alphaTab.importer.AlphaTexImporter()
  importer.initFromString(TEX, settings)
  const score = importer.readScore()
  return { score, settings }
}

function midiOf(score: alphaTab.model.Score, settings: alphaTab.Settings) {
  const midi = new alphaTab.midi.MidiFile()
  new alphaTab.midi.MidiFileGenerator(score, settings, new alphaTab.midi.AlphaSynthMidiFileHandler(midi)).generate()
  return midi
}

/** Every program change in the MIDI data, by channel. */
function programs(midi: alphaTab.midi.MidiFile): Map<number, number[]> {
  const out = new Map<number, number[]>()
  for (const track of midi.tracks) {
    for (const event of track.events) {
      if (!(event instanceof alphaTab.midi.ProgramChangeEvent)) continue
      out.set(event.channel, [...(out.get(event.channel) ?? []), event.program])
    }
  }
  return out
}

describe('the General MIDI sounds', () => {
  it('has all 128, in groups of eight that cover each once', () => {
    expect(GM_SOUNDS).toHaveLength(128)
    expect(GM_SOUNDS[26]).toBe('Jazz Guitar')
    expect(GM_SOUNDS[30]).toBe('Distortion Guitar')
    expect(GM_SOUNDS[34]).toBe('Pick Bass')
    expect(SOUND_GROUPS.map((group) => group.first).sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i * 8))
  })
})

describe('cleanSounds', () => {
  it('keeps valid programs by track index', () => {
    expect(cleanSounds({ 1: 30, 2: 0 })).toEqual({ 1: 30, 2: 0 })
  })
  it('drops what is not a program or not a track', () => {
    expect(cleanSounds({ 1: 128, 2: -1, 3: 2.5, x: 4, 4: '5' })).toBeNull()
    expect(cleanSounds({ 1: 128, 2: 29 })).toEqual({ 2: 29 })
    expect(cleanSounds(null)).toBeNull()
    expect(cleanSounds([30])).toBeNull()
  })
})

describe('applySounds', () => {
  it('changes only the chosen track, on both its channels', () => {
    const { score, settings } = load()
    const midi = midiOf(score, settings)
    const guitar = score.tracks[0].playbackInfo
    const bass = score.tracks[1].playbackInfo
    expect(programs(midi).get(guitar.primaryChannel)?.every((p) => p === 26)).toBe(true)

    expect(applySounds(midi, score, { 0: 30 })).toBeGreaterThan(0)
    const after = programs(midi)
    expect(after.get(guitar.primaryChannel)?.every((p) => p === 30)).toBe(true)
    expect(after.get(guitar.secondaryChannel)?.every((p) => p === 30)).toBe(true)
    expect(after.get(bass.primaryChannel)?.every((p) => p === 34)).toBe(true)
    // The song itself keeps the file's sound, for the editor to save.
    expect(guitar.program).toBe(26)
  })

  it('sets the chosen track to the first bank', () => {
    const { score, settings } = load()
    score.tracks[0].playbackInfo.bank = 8
    const midi = midiOf(score, settings)
    applySounds(midi, score, { 0: 29 })
    const channel = score.tracks[0].playbackInfo.primaryChannel
    const banks = midi.tracks
      .flatMap((track) => track.events)
      .filter((event): event is alphaTab.midi.ControlChangeEvent => event instanceof alphaTab.midi.ControlChangeEvent)
      .filter((event) => event.channel === channel && (event.controller === 0 || event.controller === 32))
    expect(banks.length).toBeGreaterThan(0)
    expect(banks.every((event) => event.value === 0)).toBe(true)
  })

  it('leaves drums alone and changes nothing when none is chosen', () => {
    const { score, settings } = load()
    const midi = midiOf(score, settings)
    const before = programs(midi)
    expect(applySounds(midi, score, {})).toBe(0)
    expect(applySounds(midi, score, { 2: 30 })).toBe(0)
    expect(programs(midi)).toEqual(before)
  })
})
