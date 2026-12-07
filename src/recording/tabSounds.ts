import type * as alphaTab from '@coderline/alphatab'
import { buildTimeline } from '../practice/expectedNotes'
import type { TabSound } from './align'

type TickLookup = NonNullable<alphaTab.AlphaTabApi['tickCache']>

/**
 * What every track of the tab plays, in playback order with repeats played
 * out, on the tab's time line at the written tempo: what a recording of the
 * song is lined up against. Pitches are as written, since the recording is
 * in its own key; drums count for their hits only.
 */
export function tabSounds(lookup: TickLookup): { sounds: TabSound[]; totalMs: number; bars: { tick: number; ms: number }[] } {
  const { msAt } = buildTimeline(lookup)
  const sounds: TabSound[] = []
  const seen = new Set<string>()
  for (const bar of lookup.masterBars) {
    for (let slice = bar.firstBeat; slice; slice = slice.nextBeat) {
      for (const item of slice.highlightedBeats) {
        const beat = item.beat
        const tick = bar.start + item.playbackStart
        const key = `${beat.id}:${tick}`
        if (seen.has(key)) continue
        seen.add(key)
        if (beat.isRest || beat.notes.length === 0) continue
        const ms = msAt(tick)
        const durationMs = msAt(tick + beat.playbackDuration) - ms
        if (beat.voice.bar.staff.isPercussion) {
          sounds.push({ ms, durationMs, midi: null })
          continue
        }
        for (const note of beat.notes) {
          if (note.isTieDestination || note.isDead) continue
          sounds.push({ ms, durationMs, midi: note.realValue })
        }
      }
    }
  }
  sounds.sort((a, b) => a.ms - b.ms)
  const bars = lookup.masterBars.map((bar) => ({ tick: bar.start, ms: msAt(bar.start) }))
  const end = lookup.masterBars.at(-1)?.end ?? 0
  return { sounds, totalMs: msAt(end), bars }
}
