import type { SongAudioInfo } from '../library/types'
import type { RecordingState } from './useRecording'

/** How to make a version without guitar, for saying where one comes from. */
export const SEPARATE_COMMAND = 'npm run separate -- <file>'

/** Audio files the browser can usually play; iOS greys out what it is not told about. */
export const AUDIO_ACCEPT = 'audio/*,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.flac,.webm'

/** How the recording is lined up with the tab, in a few words. */
export function lineUpText(state: RecordingState): string {
  if (state.busy === 'adding') return 'Reading the recording…'
  if (state.busy === 'backing') return 'Lining up the version without guitar with the recording…'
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

/** How the version without guitar lines up with the full band's file. */
export function backingText(info: SongAudioInfo): string {
  const ms = info.offsetMs ?? 0
  if (Math.abs(ms) < 10) return 'Lines up with the recording exactly.'
  const seconds = Math.abs(ms) >= 10000 ? Math.round(Math.abs(ms) / 1000) : (Math.abs(ms) / 1000).toFixed(Math.abs(ms) < 1000 ? 2 : 1)
  return `Starts ${seconds} s ${ms > 0 ? 'later' : 'sooner'} than the recording; played to match it.`
}
