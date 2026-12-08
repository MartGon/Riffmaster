import { MAX_SPEED, MIN_SPEED } from './format'

/**
 * What comes before the song when Play is pressed: nothing, a bar of
 * clicks, or, for selected bars, the bar before them (clicks without a
 * selection, as there is then no bar to run up from).
 */
export type CountIn = 'off' | 'clicks' | 'bar'

/** Speeding up a little on each pass of a loop, in plain Play. */
export interface Ramp {
  on: boolean
  /** Added to the speed each time, as a factor: 0.05 is 5%. */
  step: number
  /** Passes of the loop between one step and the next. */
  every: number
  /** Speed it stops at, as a factor of the written tempo. */
  upTo: number
}

export const RAMP_STEPS = [0.05, 0.1]
export const RAMP_EVERY = [1, 2, 3, 4]
export const DEFAULT_RAMP: Ramp = { on: false, step: 0.05, every: 1, upTo: 1 }

/** How big the tab is drawn, as a factor of its usual size. */
export const MIN_ZOOM = 0.5
export const MAX_ZOOM = 2

/** Choices that belong to this device rather than to a song. */
export interface Prefs {
  metronome: boolean
  countIn: CountIn
  showNotation: boolean
  showFretboard: boolean
  /** The chords of the track as diagrams above the tab. */
  showChords: boolean
  /** Finger numbers beside the notes of the tab and on the fretboard. */
  showFingering: boolean
  /** Overall volume as a factor, 1 being full. */
  masterVolume: number
  /** The sound and tuning settings beside the tab are unfolded. */
  showSound: boolean
  /** The volume of each track is shown. */
  showVolumes: boolean
  /** On a wide screen, the panel beside the tab is shown. */
  showSidebar: boolean
  /** In that panel, the sections and the tracks are unfolded. */
  showSections: boolean
  showTrackList: boolean
  /** How big the tab is drawn, 1 being its usual size on this screen. */
  zoom: number
  ramp: Ramp
}

const KEY = 'riffmaster.prefs'

/** Loudest a volume slider goes, as a factor: 1.5 is 150%. */
export const MAX_VOLUME = 1.5
const defaults: Prefs = {
  metronome: false,
  countIn: 'off',
  showNotation: false,
  showFretboard: false,
  showChords: false,
  showFingering: false,
  masterVolume: 1,
  showSound: false,
  showVolumes: false,
  showSidebar: true,
  showSections: true,
  showTrackList: true,
  zoom: 1,
  ramp: DEFAULT_RAMP,
}

/** The ramp kept, with anything out of place set back to its default. */
function rampOf(stored: unknown): Ramp {
  if (!stored || typeof stored !== 'object') return { ...DEFAULT_RAMP }
  const ramp = stored as Partial<Ramp>
  return {
    on: ramp.on === true,
    step: RAMP_STEPS.includes(ramp.step as number) ? (ramp.step as number) : DEFAULT_RAMP.step,
    every: RAMP_EVERY.includes(ramp.every as number) ? (ramp.every as number) : DEFAULT_RAMP.every,
    upTo:
      typeof ramp.upTo === 'number' && ramp.upTo >= MIN_SPEED && ramp.upTo <= MAX_SPEED
        ? Math.round(ramp.upTo * 100) / 100
        : DEFAULT_RAMP.upTo,
  }
}

/** The count-in kept, or the two switches it was made of before: Lead-in won, as it asked for more. */
function countInOf(stored: Record<string, unknown>): CountIn {
  if (stored.countIn === 'off' || stored.countIn === 'clicks' || stored.countIn === 'bar') return stored.countIn
  if (stored.leadIn === true) return 'bar'
  return stored.countIn === true ? 'clicks' : 'off'
}

export function loadPrefs(): Prefs {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs> & Record<string, unknown>
    return {
      metronome: stored.metronome === true,
      countIn: countInOf(stored),
      showNotation: stored.showNotation === true,
      showFretboard: stored.showFretboard === true,
      showChords: stored.showChords === true,
      showFingering: stored.showFingering === true,
      masterVolume:
        typeof stored.masterVolume === 'number' && stored.masterVolume >= 0 && stored.masterVolume <= MAX_VOLUME
          ? stored.masterVolume
          : 1,
      showSound: stored.showSound === true,
      showVolumes: stored.showVolumes === true,
      showSidebar: stored.showSidebar !== false,
      showSections: stored.showSections !== false,
      showTrackList: stored.showTrackList !== false,
      zoom: typeof stored.zoom === 'number' && stored.zoom >= MIN_ZOOM && stored.zoom <= MAX_ZOOM ? stored.zoom : 1,
      ramp: rampOf(stored.ramp),
    }
  } catch {
    return { ...defaults, ramp: { ...DEFAULT_RAMP } }
  }
}

export function savePrefs(change: Partial<Prefs>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...loadPrefs(), ...change }))
  } catch {
    // Storage can be unavailable (private browsing); the choice then lasts for this visit only.
  }
}
