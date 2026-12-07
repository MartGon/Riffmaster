import type { RecordingState } from './useRecording'

/** Audio files the browser can usually play; iOS greys out what it is not told about. */
export const AUDIO_ACCEPT = 'audio/*,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.flac,.webm'

/** How the recording is lined up with the tab, in a few words. */
export function lineUpText(state: RecordingState): string {
  if (state.busy === 'adding') return 'Reading the recording…'
  if (state.busy === 'aligning') return `Lining up with the tab… ${Math.round(state.progress * 100)}%`
  const settings = state.settings
  if (!settings || !state.info) return ''
  if (settings.hash !== state.info.hash || settings.anchors.length === 0) return 'Not lined up yet: it starts with the tab.'
  if (settings.source === 'tapped') return 'Lined up by tapping.'
  if (settings.source === 'auto') {
    if (state.aligned && state.aligned.confidence < 0.35) return 'Lined up by the app, but it is not sure: listen, and tap the bars where it is off.'
    return 'Lined up by the app.'
  }
  return 'Starts where it was moved to.'
}
