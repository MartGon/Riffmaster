import type * as alphaTab from '@coderline/alphatab'

/**
 * How many of a track's beats have a note that is struck, rather than held from the beat before.
 * On the staff with the most: a part written as both notation and tab is not two parts.
 */
function struckBeats(track: alphaTab.model.Track): number {
  const onStaff = (staff: alphaTab.model.Staff) => {
    let count = 0
    for (const bar of staff.bars) {
      for (const voice of bar.voices) {
        for (const beat of voice.beats) {
          if (beat.notes.some((note) => !note.isTieDestination)) count++
        }
      }
    }
    return count
  }
  return Math.max(0, ...track.staves.map(onStaff))
}

/**
 * The tracks in the order a player would want them: guitars, then basses, then
 * the rest as they come; after them the silent ones, and drums last. Of several
 * guitars the one that plays the most comes first, so that a song opens on the
 * part that carries it rather than on a solo near its end.
 */
export function tracksByInterest(score: alphaTab.model.Score): alphaTab.model.Track[] {
  const ranked = score.tracks.map((track) => {
    // General MIDI programs 24-31 are guitars and 32-39 are basses.
    const program = track.playbackInfo.program
    const family = program >= 24 && program <= 31 ? 0 : program >= 32 && program <= 39 ? 1 : 2
    const beats = struckBeats(track)
    const rank = track.staves[0]?.isPercussion ? 6 : beats > 0 ? family : family + 3
    return { track, rank, beats: family < 2 ? beats : 0 }
  })
  // Sorting keeps the score's order between equals.
  return ranked.sort((a, b) => a.rank - b.rank || b.beats - a.beats).map(({ track }) => track)
}
