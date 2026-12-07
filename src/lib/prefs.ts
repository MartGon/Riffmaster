/** Choices that belong to this device rather than to a song. */
export interface Prefs {
  metronome: boolean
  countIn: boolean
  showNotation: boolean
  showFretboard: boolean
  /** Finger numbers beside the notes of the tab and on the fretboard. */
  showFingering: boolean
  /** Overall volume as a factor, 1 being full. */
  masterVolume: number
  /** Playing selected bars starts one bar before them. */
  leadIn: boolean
  /** The sound and tuning settings beside the tab are unfolded. */
  showSound: boolean
  /** The volume of each track is shown. */
  showVolumes: boolean
  /** On a wide screen, the panel beside the tab is shown. */
  showSidebar: boolean
  /** In that panel, the sections and the tracks are unfolded. */
  showSections: boolean
  showTrackList: boolean
}

const KEY = 'riffmaster.prefs'

/** Loudest a volume slider goes, as a factor: 1.5 is 150%. */
export const MAX_VOLUME = 1.5
const defaults: Prefs = {
  metronome: false,
  countIn: false,
  showNotation: false,
  showFretboard: false,
  showFingering: false,
  masterVolume: 1,
  leadIn: false,
  showSound: false,
  showVolumes: false,
  showSidebar: true,
  showSections: true,
  showTrackList: true,
}

export function loadPrefs(): Prefs {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>
    return {
      metronome: stored.metronome === true,
      countIn: stored.countIn === true,
      showNotation: stored.showNotation === true,
      showFretboard: stored.showFretboard === true,
      showFingering: stored.showFingering === true,
      masterVolume:
        typeof stored.masterVolume === 'number' && stored.masterVolume >= 0 && stored.masterVolume <= MAX_VOLUME
          ? stored.masterVolume
          : 1,
      leadIn: stored.leadIn === true,
      showSound: stored.showSound === true,
      showVolumes: stored.showVolumes === true,
      showSidebar: stored.showSidebar !== false,
      showSections: stored.showSections !== false,
      showTrackList: stored.showTrackList !== false,
    }
  } catch {
    return { ...defaults }
  }
}

export function savePrefs(change: Partial<Prefs>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...loadPrefs(), ...change }))
  } catch {
    // Storage can be unavailable (private browsing); the choice then lasts for this visit only.
  }
}
