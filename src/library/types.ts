import type { GuitarSetups } from '../player/guitarSetup'
import type { SavedMix } from '../player/mixes'
import type { TrackSounds } from '../player/sounds'

/** Playback choices remembered for each song. */
export interface SongSettings {
  /** Playback speed factor, 1 being the written tempo. */
  speed: number
  /** Index of the track shown, or null to let the player choose. */
  trackIndex: number | null
  mutedTracks: number[]
  soloTracks: number[]
  /** Volume of each track as a factor, 1 being as written; tracks at 1 are left out. Missing in older records. */
  volumes?: Record<number, number>
  /**
   * Semitones every pitched track is shifted by when played and practised, so
   * the song can be played on a guitar tuned differently from the tab. The
   * tab itself is unchanged. Missing in older records, meaning 0.
   */
  pitch?: number
  /**
   * The player's capo and strings tuned on their own, by track index. The tab
   * is shown in frets for that guitar; the sound is unchanged. Missing when none.
   */
  setups?: GuitarSetups
  /**
   * General MIDI sounds the tracks play instead of the file's, by track
   * index. The file is unchanged. Missing when none.
   */
  sounds?: TrackSounds
  /** The song's own recording to play along with, and how it lines up with the tab. Missing when none was added. */
  recording?: RecordingSettings
  /** Mixes the player saved for the song, by name. Missing when none. */
  mixes?: SavedMix[]
}

/**
 * How a song's recording is played. The audio file stays on the device it
 * was added on; these choices sync, and the anchors are used wherever the
 * same file is added.
 */
export interface RecordingSettings {
  /** SHA-256 of the audio file the anchors were made for. */
  hash: string
  /** Where ticks of the tab are heard in the recording, in ms; see recording/syncMap.ts. */
  anchors: { tick: number; ms: number }[]
  /** How the anchors were made: only the start set, lined up by the app, or tapped. */
  source: 'start' | 'auto' | 'tapped'
  /** Whether Play plays the recording. */
  on: boolean
  /** Its volume as a factor, 1 being as recorded. */
  volume: number
  /** Whether the tab's own instruments are silent while it plays. */
  muteTab: boolean
  /** Whether the version without guitar plays in place of the full band, when this device has one. */
  backing: boolean
}

/** Which of a song's recordings: the full band, or the version with the guitar taken out. */
export type SongAudioPart = 'band' | 'backing'

/** A song's recording as kept on this device, without its sound. */
export interface SongAudioInfo {
  songId: string
  /** The file's name when it was added. */
  name: string
  /** Its media type, such as audio/mpeg. */
  type: string
  hash: string
  bytes: number
  addedAt: number
  /**
   * For the version without guitar: how much later, in ms, the same moment
   * comes in it than in the full band's file, and the hash of that file.
   */
  offsetMs?: number
  bandHash?: string
}

export const defaultSongSettings: SongSettings = {
  speed: 1,
  trackIndex: null,
  mutedTracks: [],
  soloTracks: [],
  volumes: {},
}

/**
 * A song in the library. `updatedAt` and `deletedAt` exist so that two
 * devices can later merge their libraries: the newest change wins, and a
 * deletion is kept as a marker instead of removing the record.
 */
export interface Song {
  id: string
  title: string
  artist: string
  fileName: string
  /** File size in bytes. */
  size: number
  /** SHA-256 of the file, used to recognise a file that is already in the library. */
  hash: string
  addedAt: number
  updatedAt: number
  lastOpenedAt: number
  deletedAt: number | null
  settings: SongSettings
  /**
   * Set on a deleted song that was the same file as another song added on
   * another device: the id of the song kept instead. Its practice takes move there.
   */
  mergedInto?: string
  /** The lists the song is on, such as "Gig set", with its place in each. Missing when none. */
  lists?: Record<string, number>
}

/** How one bar went in a practice take. */
export interface BarTally {
  /** Single notes of the bar that were scored. */
  scored: number
  missed: number
  /** Notes that were played, but early or late. */
  offTime: number
}

/** How one kind of note sat in a take, against the steady notes around it. */
export interface TimingGroup {
  n: number
  /** Median distance from those steady notes, in ms: positive is late. */
  ms: number
  /** Where such notes are written, the same on every repeat; a few are enough. */
  spots: number[]
}

/** How a take's notes sat against each other, by how each note was reached. A kind with too few notes is left out. */
export interface TimingTally {
  /** The same for all passes of one press of Start, which are not separate evidence. */
  sitting: number
  stringChange?: TimingGroup
  /** Jumps of several frets along one string. */
  shift?: TimingGroup
  /** Notes close after the one before, on one string and in one position. */
  fast?: TimingGroup
  /** Median distance from the beat itself; only for takes with a measured delay. */
  bias?: { n: number; ms: number }
}

/**
 * What was heard during a take, kept on this device only, so the take can be
 * listened to under the tab. Its first sample sounds with the song at
 * `songStartMs`: the delay of the microphone is already taken out.
 */
export interface TakeRecording {
  takeId: string
  songId: string
  at: number
  /** A 16-bit mono WAV file. */
  wav: ArrayBuffer
  /** Song time of the first sample, in ms at the take's speed, as the player counts it. */
  songStartMs: number
  /** The ticks to play under it, from the first note heard to the end of the take. */
  startTick: number
  endTick: number
  speed: number
  trackIndex: number
  /** Semitones the song was shifted by; missing in recordings kept before it was noted. */
  pitch?: number
}

/**
 * One finished practice take, kept so progress can be followed over time.
 * Takes are only ever added or removed whole, which keeps merging two
 * devices' histories simple.
 */
export interface TakeRecord {
  id: string
  songId: string
  /** When the take ended, in ms since the epoch. */
  at: number
  trackIndex: number
  /** Playback speed factor the take was played at. */
  speed: number
  /** First and last bar the take covered, counted from 0. */
  startBar: number
  endBar: number
  scored: number
  onTime: number
  early: number
  late: number
  missed: number
  /** Share of scored notes that were played, from 0 to 1. */
  accuracy: number
  /** Results per bar, keyed by bar index; bars without scored notes are left out. */
  bars: Record<number, BarTally>
  /** Whether the take was a round of the speed trainer. */
  trainer: boolean
  /**
   * Set when the take scored timing alone, any note counting: it says how
   * the rhythm went, not whether the notes were right.
   */
  rhythm?: boolean
  /** How the notes sat against each other. Missing in takes from before it was kept. */
  timing?: TimingTally
  /** How long the take lasted, in ms. Missing in takes from before it was kept. */
  durationMs?: number
}

/** A kind of step, as today's plan labels its steps. */
export type RoutineStepKind = 'warmup' | 'focus' | 'new' | 'review'

/** One step of a routine: a passage of a song, or a built-in exercise, for some minutes. */
export interface RoutineStep {
  /** Unique within the routine. */
  id: string
  kind: RoutineStepKind
  /** Null for a built-in exercise. */
  songId: string | null
  /** The song's title when the step was made, shown if the song is gone. */
  title: string
  /** For a built-in exercise: which one, and the file it is kept under in the library. */
  exercise?: { id: string; fileName: string }
  /** Null to let the player choose. */
  trackIndex: number | null
  /** Bars to loop, counted from 0; null for the whole piece. */
  bars: { first: number; last: number } | null
  /** Tempo to play at, 1 being the written tempo; null to leave it as it is. */
  speed: number | null
  minutes: number
  /** What to work on in this step. */
  note: string
}

/**
 * A practice routine kept to be followed instead of today's plan, such as
 * one Claude made for a gig. It syncs like a song: the newer version wins,
 * and a deletion is kept as a marker.
 */
export interface Routine {
  id: string
  name: string
  /** What the routine is for, in a sentence or two; empty if nothing is said. */
  description: string
  /** Who made it, such as "Claude". */
  author: string
  createdAt: number
  updatedAt: number
  deletedAt: number | null
  steps: RoutineStep[]
}
