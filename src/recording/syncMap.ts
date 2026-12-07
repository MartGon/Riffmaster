/**
 * Where in a recording each moment of the tab is heard. The tab's time line
 * is in playback ticks, with repeats played out, so a repeated bar has a
 * place of its own in the recording. Between two anchors the recording is
 * taken to run evenly against the tab's written tempo; before the first and
 * after the last it keeps the pace of the nearest stretch.
 */

/** A tick of the tab and the moment it is heard in the recording, in ms. */
export interface Anchor {
  tick: number
  ms: number
}

export interface SyncMap {
  /** Where in the recording a tick is heard, in ms; may lie outside the recording. */
  recordingMs(tick: number): number
  /** Recording ms per ms of the tab at its written tempo, around a tick. */
  pace(tick: number): number
  /** The tick heard at a moment of the recording. */
  tickAt(ms: number): number
}

/**
 * Anchors as kept: whole ticks, finite times, in order of tick and of time,
 * one per tick. Anchors that would make the recording run backwards are dropped.
 */
export function cleanAnchors(anchors: readonly Anchor[]): Anchor[] {
  const sorted = anchors
    .filter((anchor) => Number.isFinite(anchor.tick) && anchor.tick >= 0 && Number.isFinite(anchor.ms))
    .map((anchor) => ({ tick: Math.round(anchor.tick), ms: Math.round(anchor.ms * 10) / 10 }))
    .sort((a, b) => a.tick - b.tick)
  const out: Anchor[] = []
  for (const anchor of sorted) {
    const last = out[out.length - 1]
    if (last && anchor.tick === last.tick) continue
    if (last && anchor.ms <= last.ms) continue
    out.push(anchor)
  }
  return out
}

/**
 * Builds the map from anchors and the tab's own time line (`tabMs`: ms at
 * the written tempo for a tick, increasing). With no anchors the recording
 * starts with the tab and keeps its tempo.
 */
export function buildSyncMap(anchors: readonly Anchor[], tabMs: (tick: number) => number, tickAtTabMs: (ms: number) => number): SyncMap {
  const points = cleanAnchors(anchors).map((anchor) => ({ tick: anchor.tick, tab: tabMs(anchor.tick), ms: anchor.ms }))
  if (points.length === 0) points.push({ tick: 0, tab: tabMs(0), ms: 0 })
  const slopes = points.slice(1).map((point, i) => {
    const span = point.tab - points[i].tab
    return span > 0 ? (point.ms - points[i].ms) / span : 1
  })
  const slopeOf = (segment: number) => (slopes.length === 0 ? 1 : slopes[Math.max(0, Math.min(slopes.length - 1, segment))])

  /** The segment whose start is the last point at or before `value`, by `key`; -1 before the first. */
  const segmentBy = (value: number, key: 'tab' | 'ms') => {
    let lo = 0
    let hi = points.length - 1
    if (value < points[0][key]) return -1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (points[mid][key] <= value) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  return {
    recordingMs(tick) {
      const tab = tabMs(tick)
      const index = segmentBy(tab, 'tab')
      const from = points[Math.max(0, index)]
      return from.ms + (tab - from.tab) * slopeOf(index)
    },
    pace(tick) {
      return slopeOf(segmentBy(tabMs(tick), 'tab'))
    },
    tickAt(ms) {
      const index = segmentBy(ms, 'ms')
      const from = points[Math.max(0, index)]
      return tickAtTabMs(from.tab + (ms - from.ms) / slopeOf(index))
    },
  }
}

/** Moves every anchor by the same amount, for a recording heard a little early or late. */
export function shiftAnchors(anchors: readonly Anchor[], ms: number): Anchor[] {
  return anchors.map((anchor) => ({ tick: anchor.tick, ms: anchor.ms + ms }))
}

/**
 * Puts tapped anchors in place of those they cover: every anchor from the
 * first tapped tick to the last goes, and the tapped ones come in.
 */
export function replaceAnchors(anchors: readonly Anchor[], tapped: readonly Anchor[]): Anchor[] {
  if (tapped.length === 0) return cleanAnchors(anchors)
  const first = Math.min(...tapped.map((anchor) => anchor.tick))
  const last = Math.max(...tapped.map((anchor) => anchor.tick))
  // Kept anchors that would now run backwards against the taps are dropped by cleaning.
  const kept = anchors.filter((anchor) => anchor.tick < first || anchor.tick > last)
  const merged = [...tapped, ...kept].sort((a, b) => a.tick - b.tick)
  // Cleaning keeps the first of two clashing anchors; taps win over what was there.
  const out: Anchor[] = []
  for (const anchor of merged) {
    if (tapped.includes(anchor)) {
      while (out.length > 0 && out[out.length - 1].ms >= anchor.ms && !tapped.includes(out[out.length - 1])) out.pop()
    } else if (out.length > 0 && anchor.ms <= out[out.length - 1].ms) continue
    out.push(anchor)
  }
  return cleanAnchors(out)
}
