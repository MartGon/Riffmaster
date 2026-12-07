/**
 * What comes before the song when Play is pressed: nothing, a bar of
 * clicks, or, for selected bars, the bar before them (clicks without a
 * selection, as there is then no bar to run up from).
 */
export type CountIn = 'off' | 'clicks' | 'bar'

/** Choices that belong to this device rather than to a song. */
export interface Prefs {
  metronome: boolean
  countIn: CountIn
  showNotation: boolean
  showFretboard: boolean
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
}

const KEY = 'riffmaster.prefs'

/** Loudest a volume slider goes, as a factor: 1.5 is 150%. */
export const MAX_VOLUME = 1.5
const defaults: Prefs = {
  metronome: false,
  countIn: 'off',
  showNotation: false,
  showFretboard: false,
  showFingering: false,
  masterVolume: 1,
  showSound: false,
  showVolumes: false,
  showSidebar: true,
  showSections: true,
  showTrackList: true,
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
