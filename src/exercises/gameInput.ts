import { loadPracticeSettings } from '../practice/deviceSettings'
import { MicInput } from '../practice/micInput'

/** With no audio for this long the clock of the game has stopped, so it cannot go on fairly. */
export const STALLED_MS = 1500
/** The same for the first audio, which takes longer to arrive. */
export const FIRST_AUDIO_MS = 4000

/** Opens the audio input chosen for practice, or the default one when that is gone. */
export async function openInput(): Promise<MicInput> {
  const inputId = loadPracticeSettings().inputId
  try {
    return await MicInput.open(inputId)
  } catch (error) {
    if (!inputId || !(error instanceof DOMException) || error.name !== 'OverconstrainedError') throw error
    return MicInput.open(null)
  }
}

/** Why the input could not be opened, for the player. */
export function micProblem(error: unknown): string {
  const blocked = error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'SecurityError')
  return blocked ? 'Microphone access was blocked. Allow it for this site in your browser settings, then try again.' : 'Could not open the audio input.'
}
