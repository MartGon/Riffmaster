import { describe, expect, it } from 'vitest'
import { buildSyncMap, cleanAnchors, replaceAnchors, shiftAnchors } from './syncMap'

// 120 bpm throughout: 960 ticks a beat, 500 ms a beat.
const tabMs = (tick: number) => (tick / 960) * 500
const tickAt = (ms: number) => (ms / 500) * 960

describe('sync map', () => {
  it('without anchors plays the recording from its start at the tab tempo', () => {
    const map = buildSyncMap([], tabMs, tickAt)
    expect(map.recordingMs(1920)).toBe(1000)
    expect(map.pace(0)).toBe(1)
    expect(map.tickAt(1000)).toBe(1920)
  })

  it('with one anchor moves the start only', () => {
    const map = buildSyncMap([{ tick: 0, ms: 2500 }], tabMs, tickAt)
    expect(map.recordingMs(3840)).toBe(4500)
    expect(map.tickAt(2500)).toBe(0)
  })

  it('runs evenly between anchors and keeps the nearest pace outside them', () => {
    const anchors = [
      { tick: 0, ms: 1000 },
      { tick: 3840, ms: 2800 }, // 2000 ms of tab in 1800 ms
      { tick: 7680, ms: 5000 }, // 2000 ms of tab in 2200 ms
    ]
    const map = buildSyncMap(anchors, tabMs, tickAt)
    expect(map.recordingMs(1920)).toBeCloseTo(1900)
    expect(map.pace(1920)).toBeCloseTo(0.9)
    expect(map.pace(5000)).toBeCloseTo(1.1)
    expect(map.recordingMs(9600)).toBeCloseTo(5000 + 1000 * 1.1)
    // Before the first anchor, at the first stretch's pace.
    expect(map.recordingMs(-960)).toBeCloseTo(1000 - 450)
    for (const tick of [0, 1000, 3840, 6000, 9000]) expect(map.tickAt(map.recordingMs(tick))).toBeCloseTo(tick)
  })

  it('keeps anchors in order and drops those that would run backwards', () => {
    expect(
      cleanAnchors([
        { tick: 3840, ms: 3000 },
        { tick: 0, ms: 1000 },
        { tick: 1920, ms: 900 },
        { tick: 0, ms: 1200 },
        { tick: Number.NaN, ms: 5 },
      ]),
    ).toEqual([
      { tick: 0, ms: 1000 },
      { tick: 3840, ms: 3000 },
    ])
  })

  it('moves every anchor by a nudge', () => {
    expect(shiftAnchors([{ tick: 0, ms: 1000 }, { tick: 960, ms: 1500 }], -20)).toEqual([
      { tick: 0, ms: 980 },
      { tick: 960, ms: 1480 },
    ])
  })

  it('puts tapped anchors in place of those they cover', () => {
    const before = [0, 1, 2, 3, 4, 5].map((bar) => ({ tick: bar * 3840, ms: 1000 + bar * 2000 }))
    const tapped = [
      { tick: 2 * 3840, ms: 5100 },
      { tick: 3 * 3840, ms: 7200 },
    ]
    expect(replaceAnchors(before, tapped).map((anchor) => anchor.ms)).toEqual([1000, 3000, 5100, 7200, 9000, 11000])
    // A tap later than the anchors after it pushes them out.
    const late = [{ tick: 3840, ms: 6000 }]
    expect(replaceAnchors(before, late).map((anchor) => anchor.ms)).toEqual([1000, 6000, 7000, 9000, 11000])
    // Earlier than those before it, they give way.
    const early = [{ tick: 4 * 3840, ms: 2000 }]
    expect(replaceAnchors(before, early).map((anchor) => anchor.ms)).toEqual([1000, 2000, 11000])
  })
})
