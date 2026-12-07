import type { RecordingSettings } from '../library/types'
import { cleanAnchors } from './syncMap'

/** Most anchors kept for one recording: a bar each for a long song, with room for taps. */
export const MAX_ANCHORS = 2000
/** Loudest the recording goes, as a factor. */
export const MAX_RECORDING_VOLUME = 1.5

const SOURCES: RecordingSettings['source'][] = ['start', 'auto', 'tapped']

/**
 * A song's recording settings as the app can use them, or undefined. They
 * come from other devices and from backups, so nothing is taken on trust.
 */
export function cleanRecordingSettings(value: unknown): RecordingSettings | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (typeof record.hash !== 'string' || !/^[0-9a-f]{64}$/.test(record.hash)) return undefined
  const anchors = Array.isArray(record.anchors)
    ? cleanAnchors(
        record.anchors
          .slice(0, MAX_ANCHORS)
          .filter((item): item is { tick: number; ms: number } => typeof item === 'object' && item !== null && typeof item.tick === 'number' && typeof item.ms === 'number'),
      )
    : []
  const volume = typeof record.volume === 'number' && Number.isFinite(record.volume) ? Math.min(MAX_RECORDING_VOLUME, Math.max(0, record.volume)) : 1
  return {
    hash: record.hash,
    anchors,
    source: SOURCES.includes(record.source as RecordingSettings['source']) ? (record.source as RecordingSettings['source']) : 'start',
    on: record.on !== false,
    volume,
    muteTab: record.muteTab === true,
    backing: record.backing === true,
  }
}

/** Settings for a recording just added: it starts with the tab, and plays. */
export function newRecordingSettings(hash: string, previous?: RecordingSettings): RecordingSettings {
  // The same file again keeps how it was lined up.
  if (previous && previous.hash === hash) return { ...previous, on: true }
  return { hash, anchors: [], source: 'start', on: true, volume: previous?.volume ?? 1, muteTab: previous?.muteTab ?? true, backing: previous?.backing ?? false }
}
