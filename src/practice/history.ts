import type { BarTally, TakeRecord } from '../library/types'
import { clampSpeed } from '../lib/format'
import type { NoteResult } from './matching'

/**
 * Takes with fewer scored notes than this say too little to be worth
 * keeping. Takes in which no note at all was heard are not kept either.
 */
export const MIN_NOTES_TO_RECORD = 4

/** Tallies a take's results per bar. `bars[i]` is the bar of the note `results[i]` belongs to. */
export function tallyBars(bars: number[], results: NoteResult[]): Record<number, BarTally> {
  const tally: Record<number, BarTally> = {}
  results.forEach((result, index) => {
    if (result.grade === 'unscored') return
    const entry = (tally[bars[index]] ??= { scored: 0, missed: 0, offTime: 0 })
    entry.scored++
    if (result.grade === 'missed') entry.missed++
    else if (result.grade !== 'onTime') entry.offTime++
  })
  return tally
}

export interface TroubleBar {
  /** Bar index, counted from 0. */
  bar: number
  /** Share of the bar's notes that went wrong, from 0 to 1; a mistimed note counts half. */
  trouble: number
  scored: number
  missed: number
  offTime: number
}

/**
 * Finds the bars that go wrong most often, from the most recent takes.
 * Bars that only went wrong once in a single note are left out, as that is
 * as likely a slip as a habit.
 */
export function troubleBars(takes: TakeRecord[], options: { recent?: number; limit?: number } = {}): TroubleBar[] {
  const recent = takes.slice(-(options.recent ?? 5))
  const totals = new Map<number, BarTally>()
  for (const take of recent) {
    for (const [bar, tally] of Object.entries(take.bars)) {
      const entry = totals.get(Number(bar)) ?? { scored: 0, missed: 0, offTime: 0 }
      entry.scored += tally.scored
      entry.missed += tally.missed
      entry.offTime += tally.offTime
      totals.set(Number(bar), entry)
    }
  }
  const list: TroubleBar[] = []
  for (const [bar, tally] of totals) {
    const weight = tally.missed + tally.offTime / 2
    if (weight < 1.5) continue
    const trouble = weight / tally.scored
    if (trouble < 0.25) continue
    list.push({ bar, trouble, ...tally })
  }
  list.sort((a, b) => b.trouble - a.trouble || b.missed - a.missed || a.bar - b.bar)
  return list.slice(0, options.limit ?? 3)
}

/** Bars that go wrong together, practised as one passage of the "Practise my mistakes" drill. */
export interface MistakePassage {
  /** First and last bar, counted from 0. */
  first: number
  last: number
  /** Tempo the speed trainer starts it at. */
  speed: number
}

/** Share of a bar that must go right for it to count as clean; as in the plan. */
const CLEAN = 0.9
/** The drill starts below the written tempo, so there is a step or two to climb. */
const HIGHEST_START = 0.9
const LOWEST_START = 0.4
/** Bars in one passage at most; one bar between two trouble bars is played with them. */
const PASSAGE_BARS = 4

/**
 * Tempo to start a bar at: the fastest at which it last went cleanly, or
 * else below the tempo it went wrong at, the more below the worse it went.
 */
function startSpeed(takes: TakeRecord[], bar: number): number {
  let fastestClean: number | null = null
  let latest: { speed: number; quality: number } | null = null
  for (const take of takes) {
    const tally = take.bars[bar]
    if (!tally || tally.scored === 0) continue
    const quality = 1 - (tally.missed + tally.offTime / 2) / tally.scored
    latest = { speed: take.speed, quality }
    if (quality >= CLEAN - 1e-9) fastestClean = Math.max(fastestClean ?? 0, take.speed)
  }
  const speed = fastestClean ?? (latest ? latest.speed - (latest.quality >= 0.7 ? 0.1 : 0.2) : HIGHEST_START)
  return clampSpeed(Math.min(HIGHEST_START, Math.max(LOWEST_START, speed)))
}

/**
 * The bars that keep going wrong (see troubleBars), as passages in the order
 * of the song: neighbouring bars are played together, each passage from the
 * tempo its hardest bar can manage. Tempos are judged from the last 20 takes.
 */
export function mistakePassages(takes: TakeRecord[], options: { recent?: number; limit?: number } = {}): MistakePassage[] {
  const bars = troubleBars(takes, options)
    .map((trouble) => trouble.bar)
    .sort((a, b) => a - b)
  const groups: number[][] = []
  for (const bar of bars) {
    const group = groups.at(-1)
    if (group && bar - group[group.length - 1] <= 2 && bar - group[0] < PASSAGE_BARS) group.push(bar)
    else groups.push([bar])
  }
  const recent = takes.slice(-20)
  return groups.map((group) => ({
    first: group[0],
    last: group[group.length - 1],
    speed: Math.min(...group.map((bar) => startSpeed(recent, bar))),
  }))
}

/** "bar 12" or "bars 12–13", counted from 1. */
export function passageName(passage: { first: number; last: number }): string {
  return passage.first === passage.last ? `bar ${passage.first + 1}` : `bars ${passage.first + 1}–${passage.last + 1}`
}

export interface HistorySummary {
  takes: number
  best: TakeRecord | null
  last: TakeRecord | null
}

export function summarizeHistory(takes: TakeRecord[]): HistorySummary {
  let best: TakeRecord | null = null
  for (const take of takes) {
    // Between equally accurate takes the faster one is the better.
    if (!best || take.accuracy > best.accuracy || (take.accuracy === best.accuracy && take.speed >= best.speed)) {
      best = take
    }
  }
  return { takes: takes.length, best, last: takes[takes.length - 1] ?? null }
}
