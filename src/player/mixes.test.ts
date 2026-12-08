import { describe, expect, it } from 'vitest'
import { builtInMixes, captureMix, cleanMixes, isBass, keepMix, MAX_SAVED_MIXES, type MixState, type MixTrack, mixMatches, savedChoices } from './mixes'

const GUITAR = [64, 59, 55, 50, 45, 40]
const BASS = [43, 38, 33, 28]

const track = (index: number, label: string, kind: 'guitar' | 'bass' | 'drums' | 'keys', extra: Partial<MixTrack> = {}): MixTrack => ({
  index,
  label,
  name: label,
  muted: false,
  solo: false,
  volume: 1,
  percussion: kind === 'drums',
  tuning: kind === 'guitar' ? GUITAR : kind === 'bass' ? BASS : [],
  ...extra,
})

const band = (): MixTrack[] => [track(0, 'Lead', 'guitar'), track(1, 'Rhythm', 'guitar'), track(2, 'Bass', 'bass'), track(3, 'Drums', 'drums'), track(4, 'Keys', 'keys')]

const state = (extra: Partial<MixState> = {}): MixState => ({ tracks: band(), shown: 1, metronome: false, recording: null, hasBacking: false, ...extra })
const ids = (mixes: { id: string }[]) => mixes.map((mix) => mix.id)
const find = (s: MixState, id: string) => builtInMixes(s).find((mix) => mix.id === id)!

describe('isBass', () => {
  it('knows a bass by its strings or its name', () => {
    expect(isBass({ percussion: false, tuning: BASS, name: 'Track 3' })).toBe(true)
    expect(isBass({ percussion: false, tuning: [48, 43, 38, 33, 28, 23], name: 'Six' })).toBe(true)
    expect(isBass({ percussion: false, tuning: GUITAR, name: 'Guitar' })).toBe(false)
    // Seven and eight strings, or tuned right down, are still guitars.
    expect(isBass({ percussion: false, tuning: [64, 59, 55, 50, 45, 40, 35], name: 'Seven' })).toBe(false)
    expect(isBass({ percussion: false, tuning: [57, 52, 48, 43, 38, 33], name: 'Drop A' })).toBe(false)
    expect(isBass({ percussion: false, tuning: GUITAR, name: 'Bass guitar' })).toBe(true)
    expect(isBass({ percussion: true, tuning: [], name: 'Bass drum' })).toBe(false)
  })
})

describe('builtInMixes', () => {
  it('offers the tab mixes for the track shown', () => {
    expect(ids(builtInMixes(state()))).toEqual(['full', 'without-mine', 'mine-alone', 'rhythm', 'click'])
    expect(find(state(), 'without-mine').change).toMatchObject({ muted: [1], solo: [] })
    expect(find(state(), 'mine-alone').change).toMatchObject({ muted: [], solo: [1] })
    expect(find(state(), 'mine-alone').title).toContain('Rhythm')
    expect(find(state(), 'rhythm')).toMatchObject({ name: 'Drums and bass', change: { solo: [2, 3] } })
    expect(find(state(), 'click').change).toMatchObject({ muted: [0, 1, 2, 3, 4], solo: [], metronome: true })
    // The tab's mixes leave the recording alone when there is none.
    expect(find(state(), 'full').change.recording).toBeUndefined()
  })

  it('names the rhythm mix for what the song has, and leaves it out when it is all there is', () => {
    const noBass = state({ tracks: [track(0, 'Guitar', 'guitar'), track(1, 'Drums', 'drums')], shown: 0 })
    expect(find(noBass, 'rhythm').name).toBe('Drums only')
    const noDrums = state({ tracks: [track(0, 'Guitar', 'guitar'), track(1, 'Bass', 'bass')], shown: 0 })
    expect(find(noDrums, 'rhythm').name).toBe('Bass only')
    const rhythmOnly = state({ tracks: [track(0, 'Bass', 'bass'), track(1, 'Drums', 'drums')], shown: 0 })
    expect(ids(builtInMixes(rhythmOnly))).not.toContain('rhythm')
  })

  it('has no part mixes for a song of one track', () => {
    expect(ids(builtInMixes(state({ tracks: [track(0, 'Guitar', 'guitar')], shown: 0 })))).toEqual(['full', 'click'])
  })

  it('adds the recording mixes when the device has it', () => {
    const recording = { on: false, backing: false, muteTab: true, volume: 1 }
    const withRecording = state({ recording })
    expect(ids(builtInMixes(withRecording))).toEqual(['full', 'without-mine', 'mine-alone', 'rhythm', 'click', 'recording', 'recording-mine'])
    // The tab's mixes stop the recording.
    expect(find(withRecording, 'full').change.recording).toEqual({ on: false })
    expect(find(withRecording, 'recording-mine')).toMatchObject({ name: 'Recording and my part', change: { solo: [1], recording: { on: true, backing: false, muteTab: false } } })
    const withBacking = state({ recording, hasBacking: true })
    expect(ids(builtInMixes(withBacking))).toContain('recording-backing')
    expect(find(withBacking, 'recording-mine')).toMatchObject({ name: 'Without guitar and my part', change: { recording: { backing: true } } })
  })
})

describe('mixMatches', () => {
  it('finds the mix playing now', () => {
    const now = state()
    const matching = builtInMixes(now).filter((mix) => mixMatches(mix.change, now))
    expect(ids(matching)).toEqual(['full'])
    const muted = state({ tracks: band().map((t) => (t.index === 1 ? { ...t, muted: true } : t)) })
    expect(ids(builtInMixes(muted).filter((mix) => mixMatches(mix.change, muted)))).toEqual(['without-mine'])
  })

  it('leaves out what a mix does not set', () => {
    // Volumes are left alone by the app's mixes.
    const louder = state({ tracks: band().map((t) => ({ ...t, volume: 0.5 })) })
    expect(mixMatches(find(louder, 'full').change, louder)).toBe(true)
    // The click counts only for Click only.
    const clicking = state({ metronome: true })
    expect(mixMatches(find(clicking, 'full').change, clicking)).toBe(true)
    const allMuted = state({ tracks: band().map((t) => ({ ...t, muted: true })) })
    expect(mixMatches(find(allMuted, 'click').change, allMuted)).toBe(false)
    expect(mixMatches(find(allMuted, 'click').change, { ...allMuted, metronome: true })).toBe(true)
  })

  it('does not look at the tab while the recording plays with it silent', () => {
    const playing = state({ recording: { on: true, backing: false, muteTab: true, volume: 1 }, tracks: band().map((t) => ({ ...t, solo: t.index === 0 })) })
    expect(mixMatches(find(playing, 'recording').change, playing)).toBe(true)
    expect(mixMatches(find(playing, 'full').change, playing)).toBe(false)
    // Without guitar is the same as the full band when the device has no such version.
    expect(mixMatches({ recording: { on: true, backing: true, muteTab: true } }, playing)).toBe(true)
    expect(mixMatches({ recording: { on: true, backing: true, muteTab: true } }, { ...playing, hasBacking: true })).toBe(false)
  })

  it('takes no account of tracks a mix names that the song no longer has', () => {
    expect(mixMatches({ muted: [1, 9], solo: [] }, state({ tracks: band().map((t) => ({ ...t, muted: t.index === 1 })) }))).toBe(true)
  })
})

describe('saved mixes', () => {
  const now = state({
    tracks: band().map((t) => ({ ...t, muted: t.index === 4, volume: t.index === 3 ? 0.6 : 1 })),
    metronome: true,
    recording: { on: false, backing: false, muteTab: true, volume: 0.8 },
  })

  it('keeps the whole mix, and finds it again', () => {
    const mix = captureMix('Quiet drums', now)
    expect(mix).toEqual({ name: 'Quiet drums', muted: [4], solo: [], volumes: { 3: 0.6 }, metronome: true, recording: { on: false, backing: false, muteTab: true, volume: 0.8 } })
    const [choice] = savedChoices([mix])
    expect(choice).toMatchObject({ id: 'saved:Quiet drums', saved: true })
    expect(mixMatches(choice.change, now)).toBe(true)
    // Each volume counts in a saved mix.
    expect(mixMatches(choice.change, { ...now, tracks: now.tracks.map((t) => ({ ...t, volume: t.index === 0 ? 0.9 : t.volume })) })).toBe(false)
    // On a device without the recording, its part is left out.
    expect(captureMix('Here', { ...now, recording: null }).recording).toBeUndefined()
    expect(mixMatches(choice.change, { ...now, recording: null })).toBe(true)
  })

  it('replaces a mix of the same name, in its place, and keeps no more than the most', () => {
    const a = captureMix('A', now)
    const b = captureMix('B', now)
    const again = { ...captureMix('a', now), metronome: false }
    expect(keepMix([a, b], again)).toEqual([again, b])
    let many = [a]
    for (let i = 0; i < MAX_SAVED_MIXES + 3; i++) many = keepMix(many, captureMix(`Mix ${i}`, now))
    expect(many).toHaveLength(MAX_SAVED_MIXES)
    expect(many.at(-1)?.name).toBe(`Mix ${MAX_SAVED_MIXES + 2}`)
  })

  it('takes nothing on trust from another device or a backup', () => {
    expect(cleanMixes(undefined, 1.5, 1.5)).toEqual([])
    expect(cleanMixes('x', 1.5, 1.5)).toEqual([])
    const cleaned = cleanMixes(
      [
        { name: '  Practice  ', muted: [1, 1, -2, 'x', 2.5], solo: 'no', volumes: { 0: 9, 1: 1, x: 0.5, 2: -1 }, metronome: 'yes', recording: { on: true, volume: 7 } },
        { name: 'practice', muted: [] },
        { name: '', muted: [] },
        { name: 'x'.repeat(100) },
        null,
      ],
      1.5,
      1.5,
    )
    expect(cleaned).toEqual([
      { name: 'Practice', muted: [1], solo: [], volumes: { 0: 1.5, 2: 0 }, metronome: false, recording: { on: true, backing: false, muteTab: false, volume: 1.5 } },
      { name: 'x'.repeat(40), muted: [], solo: [], volumes: {}, metronome: false },
    ])
  })
})
