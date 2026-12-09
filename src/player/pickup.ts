import * as alphaTab from '@coderline/alphatab'

type Score = alphaTab.model.Score

/**
 * Whether the first bar is a pick-up the file does not mark as one: shorter
 * than its time signature in every track. Guitar Pro would play the rest of
 * that bar as silence; tabs from sites that write a pick-up this way (such as
 * Songsterr) play it short.
 */
export function hasUnmarkedPickup(score: Score): boolean {
  const first = score.masterBars[0]
  if (!first || first.isAnacrusis || score.masterBars.length < 2) return false
  let longest = 0
  for (const track of score.tracks) {
    for (const staff of track.staves) {
      const bar = staff.bars[0]
      if (bar) longest = Math.max(longest, bar.calculateDuration())
    }
  }
  return longest > 0 && longest < first.calculateDuration(false)
}

/**
 * The song with an unmarked pick-up bar marked, so it plays and is drawn as
 * one; otherwise the song itself. Marking it means building the song again,
 * as alphaTab works out where each bar starts while the song is put together.
 */
export function markPickup(score: Score, settings: alphaTab.Settings): Score {
  if (!hasUnmarkedPickup(score)) return score
  const js = alphaTab.model.JsonConverter.scoreToJsObject(score) as Map<string, unknown>
  const masters = js.get('masterbars') as Map<string, unknown>[]
  masters[0].set('isanacrusis', true)
  return alphaTab.model.JsonConverter.jsObjectToScore(js, settings)
}

/** Reads a tab file the way the player shows it. */
export function loadScore(data: Uint8Array, settings: alphaTab.Settings): Score {
  return markPickup(alphaTab.importer.ScoreLoader.loadScoreFromBytes(data, settings), settings)
}

/**
 * Numbers the bars of a song that starts with a pick-up by their place, the
 * pick-up being bar 1, as the rest of the app counts them. alphaTab would
 * leave the pick-up unnumbered and count from the bar after it. Guitar Pro
 * files do not keep these numbers, and the editor leaves them out of its
 * copies (see `serialize`), so they are set again after every edit.
 */
export function numberBarsInOrder(score: Score): void {
  if (!score.masterBars[0]?.isAnacrusis) return
  for (const bar of score.masterBars) bar.customBarNumberText = String(bar.index + 1)
}

/** Takes out the numbers `numberBarsInOrder` gave a song's bars, in its serialized form. */
export function forgetBarNumbers(masterBars: Map<string, unknown>[]): void {
  if (!masterBars[0]?.get('isanacrusis')) return
  for (const bar of masterBars) bar.delete('custombarnumbertext')
}
