/**
 * How long a report of the song's position is counted on, in ms. On a busy
 * page the song itself stalls too, often: kept for a second, the reports put
 * the clock 50 ms ahead of it and more; kept for this long, it stays with it.
 */
const KEEP_MS = 250

/**
 * Where the song is now, from the player's position reports. A busy page
 * gets them late, several at once, but never early: so of the latest ones
 * the least delayed is nearest the truth, and a burst of late ones changes
 * little. When the song falls behind, the clock follows once the reports
 * from before are out of date.
 */
export class SongClock {
  private reports: { at: number; behind: number }[] = []
  private lastSongMs = Number.NEGATIVE_INFINITY

  /** Takes in that at `pageMs` on the page's clock the song was said to be at `songMs`. */
  report(pageMs: number, songMs: number): void {
    // Gone back, as at the turn of a loop: what was known no longer holds.
    if (songMs < this.lastSongMs) this.reset()
    this.lastSongMs = songMs
    this.reports.push({ at: pageMs, behind: pageMs - songMs })
    this.reports = this.reports.filter((report) => pageMs - report.at <= KEEP_MS)
  }

  /** Forgets everything, after a jump or a stop. */
  reset(): void {
    this.reports = []
    this.lastSongMs = Number.NEGATIVE_INFINITY
  }

  /** When the last report came, on the page's clock; null without one. */
  get reportedAt(): number | null {
    return this.reports.at(-1)?.at ?? null
  }

  /** Where the song is at `pageMs`; null before the first report. */
  songMs(pageMs: number): number | null {
    return this.reports.length > 0 ? pageMs - Math.min(...this.reports.map((report) => report.behind)) : null
  }
}
