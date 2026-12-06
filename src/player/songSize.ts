import type * as alphaTab from '@coderline/alphatab'

/**
 * The bars of each track that practice scores, by track index: bars on any
 * staff with a note that is neither muted, tied on nor a grace note.
 */
export function scoredBars(score: alphaTab.model.Score): Map<number, Set<number>> {
  const byTrack = new Map<number, Set<number>>()
  for (const track of score.tracks) {
    const scored = new Set<number>()
    for (const staff of track.staves) {
      for (const bar of staff.bars) {
        const has = bar.voices.some((voice) =>
          voice.beats.some(
            (beat) =>
              !beat.isRest && beat.graceType === 0 && beat.notes.some((note) => !note.isDead && !note.isTieDestination),
          ),
        )
        if (has) scored.add(bar.index)
      }
    }
    byTrack.set(track.index, scored)
  }
  return byTrack
}

/** How many bars of each track have notes practice scores, by track index. */
export function notedBarCounts(score: alphaTab.model.Score): Record<number, number> {
  const noted: Record<number, number> = {}
  for (const [track, bars] of scoredBars(score)) noted[track] = bars.size
  return noted
}
