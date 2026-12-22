import { describe, expect, it } from 'vitest'
import { SongClock } from './songClock'

describe('the song clock', () => {
  it('is not thrown off by reports that come late, all at once', () => {
    const clock = new SongClock()
    for (let song = 0; song <= 500; song += 10) clock.report(1000 + song, song)
    // The page is busy for 200 ms, then gets twenty reports together.
    for (let song = 510; song <= 700; song += 10) clock.report(1700, song)
    expect(clock.songMs(1700)).toBe(700)
    for (let song = 710; song <= 760; song += 10) clock.report(1850, song)
    expect(clock.songMs(1850)).toBe(850)
  })
  it('follows a song that really fell behind, after a moment', () => {
    const clock = new SongClock()
    for (let song = 0; song <= 500; song += 10) clock.report(1000 + song, song)
    for (let song = 510; song <= 800; song += 10) clock.report(1100 + song, song)
    expect(clock.songMs(1900)).toBe(800)
  })
  it('starts afresh when the song goes back, and knows nothing before a report', () => {
    const clock = new SongClock()
    expect(clock.songMs(5)).toBeNull()
    expect(clock.reportedAt).toBeNull()
    clock.report(1000, 900)
    clock.report(1010, 0)
    expect(clock.songMs(1020)).toBe(10)
    expect(clock.reportedAt).toBe(1010)
    clock.reset()
    expect(clock.songMs(1020)).toBeNull()
  })
})
