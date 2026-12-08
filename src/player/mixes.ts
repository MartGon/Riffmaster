import type { Instrument } from './instrument'

/**
 * Mixes: the mute, solo and volume of each track, the click and the song's
 * recording, set in one go. A few come with the app, made for the song and
 * the track shown ("Without my part", "Drums and bass", "Click only"…); the
 * player can save the mix they have under a name, kept with the song.
 */

/** How the song's recording plays, as a mix sets it. */
export interface RecordingMix {
  /** Play the recording. */
  on: boolean
  /** The version without guitar in place of the full band. */
  backing: boolean
  /** The tab's own instruments silent while it plays. */
  muteTab: boolean
  /** Its level, as a factor. */
  volume: number
}

/** A mix as it is kept with a song. Track indices as in the song. */
export interface SavedMix {
  name: string
  muted: number[]
  solo: number[]
  /** Volume of each track other than 1. */
  volumes: Record<number, number>
  metronome: boolean
  /** Missing when the song had no recording on the device it was saved on. */
  recording?: RecordingMix
}

/** What a mix changes; anything left out is left as it is. */
export interface MixChange {
  muted?: number[]
  solo?: number[]
  volumes?: Record<number, number>
  metronome?: boolean
  recording?: Partial<RecordingMix>
}

/** One of the mixes offered: the app's own or one saved. */
export interface MixChoice {
  id: string
  name: string
  /** What it does, in words. */
  title: string
  change: MixChange
  saved: boolean
}

/** What the mix choices are made from and checked against. */
export interface MixTrack {
  index: number
  label: string
  muted: boolean
  solo: boolean
  volume: number
  percussion: boolean
  /** Open strings, as MIDI numbers; empty for drums. */
  tuning: number[]
  name: string
  /** The instrument the track list shows it as, when known. */
  instrument?: Instrument
}

export interface MixState {
  tracks: MixTrack[]
  /** Index of the track shown: the player's part. */
  shown: number
  metronome: boolean
  /** The recording's settings, when this device has it; null otherwise. */
  recording: RecordingMix | null
  /** This device has the version without guitar too. */
  hasBacking: boolean
}

/** Most mixes kept for one song. */
export const MAX_SAVED_MIXES = 12
/** Longest name a mix may have. */
export const MAX_MIX_NAME = 40

/**
 * A bass, or called one. Its highest string is far below a guitar's: G2 or
 * C3 on a bass, an E4 or so on a guitar however low it is tuned.
 */
export function isBass(track: Pick<MixTrack, 'percussion' | 'tuning' | 'name' | 'instrument'>): boolean {
  // As the track list shows it, so that "Drums and bass" is what it says.
  if (track.instrument) return track.instrument === 'bass'
  if (track.percussion || track.tuning.length === 0) return false
  return Math.max(...track.tuning) < 52 || /\bbass\b/i.test(track.name)
}

const sameSet = (a: number[], b: number[]) => a.length === b.length && a.every((value) => b.includes(value))

/** The mixes the app offers for the song and the track shown. */
export function builtInMixes(state: MixState): MixChoice[] {
  const { tracks, shown } = state
  const mine = tracks.find((track) => track.index === shown)
  const all = tracks.map((track) => track.index)
  // The tab's mixes are the tab alone: the recording stops.
  const tabOnly: Partial<RecordingMix> | undefined = state.recording ? { on: false } : undefined
  const mixes: MixChoice[] = [
    {
      id: 'full',
      name: 'Full band',
      title: 'Every track of the tab, none muted or soloed',
      change: { muted: [], solo: [], recording: tabOnly },
      saved: false,
    },
  ]
  if (mine && tracks.length > 1) {
    mixes.push(
      {
        id: 'without-mine',
        name: 'Without my part',
        title: `Every track but ${mine.label}, the track shown, to play it yourself`,
        change: { muted: [shown], solo: [], recording: tabOnly },
        saved: false,
      },
      {
        id: 'mine-alone',
        name: 'My part alone',
        title: `${mine.label}, the track shown, on its own`,
        change: { muted: [], solo: [shown], recording: tabOnly },
        saved: false,
      },
    )
  }
  const drums = tracks.filter((track) => track.percussion).map((track) => track.index)
  const basses = tracks.filter(isBass).map((track) => track.index)
  const rhythm = [...drums, ...basses]
  if (rhythm.length > 0 && rhythm.length < tracks.length) {
    const name = drums.length > 0 && basses.length > 0 ? 'Drums and bass' : drums.length > 0 ? 'Drums only' : 'Bass only'
    mixes.push({
      id: 'rhythm',
      name,
      title: `${name}, to keep time to`,
      change: { muted: [], solo: rhythm.sort((a, b) => a - b), recording: tabOnly },
      saved: false,
    })
  }
  mixes.push({
    id: 'click',
    name: 'Click only',
    title: 'The metronome and nothing else',
    change: { muted: all, solo: [], metronome: true, recording: tabOnly },
    saved: false,
  })
  if (state.recording) {
    mixes.push({
      id: 'recording',
      name: 'Recording',
      title: "The song's recording, the full band, with the tab silent",
      change: { recording: { on: true, backing: false, muteTab: true } },
      saved: false,
    })
    if (state.hasBacking) {
      mixes.push({
        id: 'recording-backing',
        name: 'Recording without guitar',
        title: 'The version of the recording without guitar, with the tab silent',
        change: { recording: { on: true, backing: true, muteTab: true } },
        saved: false,
      })
    }
    if (mine && !mine.percussion) {
      mixes.push({
        id: 'recording-mine',
        name: state.hasBacking ? 'Without guitar and my part' : 'Recording and my part',
        title: `The ${state.hasBacking ? 'version without guitar' : 'recording'} with ${mine.label} from the tab over it, to follow`,
        change: { muted: [], solo: [shown], recording: { on: true, backing: state.hasBacking, muteTab: false } },
        saved: false,
      })
    }
  }
  return mixes
}

/** The mixes saved with the song, as choices. */
export function savedChoices(saved: SavedMix[]): MixChoice[] {
  return saved.map((mix) => ({
    id: `saved:${mix.name}`,
    name: mix.name,
    title: `${mix.name}: a mix saved with this song`,
    change: { muted: mix.muted, solo: mix.solo, volumes: mix.volumes, metronome: mix.metronome, recording: mix.recording },
    saved: true,
  }))
}

/**
 * Whether the mix is what is playing now. What it leaves alone does not
 * count; nor do the recording's settings on a device without it, or the
 * tab's while the recording plays with the tab silent.
 */
export function mixMatches(change: MixChange, state: MixState): boolean {
  const recording = state.recording
  if (change.recording && recording) {
    const wanted = change.recording
    if (wanted.on !== undefined && wanted.on !== recording.on) return false
    if (recording.on) {
      if (wanted.muteTab !== undefined && wanted.muteTab !== recording.muteTab) return false
      if (wanted.backing !== undefined && state.hasBacking && wanted.backing !== recording.backing) return false
      if (wanted.volume !== undefined && Math.abs(wanted.volume - recording.volume) > 0.001) return false
    }
  }
  if (change.metronome !== undefined && change.metronome !== state.metronome) return false
  // The tab's instruments are not heard: how they are set does not matter.
  if (recording?.on && recording.muteTab) return true
  const indices = new Set(state.tracks.map((track) => track.index))
  const present = (list: number[]) => list.filter((index) => indices.has(index))
  if (change.muted && !sameSet(present(change.muted), state.tracks.filter((track) => track.muted).map((track) => track.index))) return false
  if (change.solo && !sameSet(present(change.solo), state.tracks.filter((track) => track.solo).map((track) => track.index))) return false
  if (change.volumes) {
    for (const track of state.tracks) {
      if (Math.abs((change.volumes[track.index] ?? 1) - track.volume) > 0.001) return false
    }
  }
  return true
}

/** The mix playing now, to keep under a name. */
export function captureMix(name: string, state: MixState): SavedMix {
  const mix: SavedMix = {
    name,
    muted: state.tracks.filter((track) => track.muted).map((track) => track.index),
    solo: state.tracks.filter((track) => track.solo).map((track) => track.index),
    volumes: Object.fromEntries(state.tracks.filter((track) => track.volume !== 1).map((track) => [track.index, track.volume])),
    metronome: state.metronome,
  }
  if (state.recording) mix.recording = { ...state.recording }
  return mix
}

/** Keeps a mix with the others: one of the same name is replaced, in its place. */
export function keepMix(saved: SavedMix[], mix: SavedMix): SavedMix[] {
  const at = saved.findIndex((item) => item.name.toLowerCase() === mix.name.toLowerCase())
  if (at >= 0) return saved.map((item, index) => (index === at ? mix : item))
  return [...saved, mix].slice(-MAX_SAVED_MIXES)
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const indices = (value: unknown): number[] =>
  Array.isArray(value) ? [...new Set(value.filter((item): item is number => Number.isInteger(item) && item >= 0 && item < 1000))] : []
const level = (value: unknown, max: number): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(0, value)) : null

/**
 * A song's saved mixes as the app can use them. They come from other devices
 * and from backups, so nothing is taken on trust.
 */
export function cleanMixes(value: unknown, maxVolume: number, maxRecordingVolume: number): SavedMix[] {
  if (!Array.isArray(value)) return []
  const out: SavedMix[] = []
  for (const item of value.slice(0, MAX_SAVED_MIXES)) {
    if (!isObject(item) || typeof item.name !== 'string') continue
    const name = item.name.trim().slice(0, MAX_MIX_NAME)
    if (!name || out.some((mix) => mix.name.toLowerCase() === name.toLowerCase())) continue
    const volumes: Record<number, number> = {}
    if (isObject(item.volumes)) {
      for (const [track, volume] of Object.entries(item.volumes)) {
        const kept = level(volume, maxVolume)
        if (/^\d{1,3}$/.test(track) && kept !== null && kept !== 1) volumes[Number(track)] = kept
      }
    }
    const mix: SavedMix = { name, muted: indices(item.muted), solo: indices(item.solo), volumes, metronome: item.metronome === true }
    if (isObject(item.recording)) {
      const recording = item.recording
      mix.recording = {
        on: recording.on === true,
        backing: recording.backing === true,
        muteTab: recording.muteTab === true,
        volume: level(recording.volume, maxRecordingVolume) ?? 1,
      }
    }
    out.push(mix)
  }
  return out
}
