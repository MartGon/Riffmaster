import * as alphaTab from '@coderline/alphatab'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultSongSettings, type Song, type TakeRecord } from '../src/library/types'
import { notedBarCounts } from '../src/player/songSize'
import { libraryFromRows, type Library } from './library'
import { findSong, getBars, getPracticeHistory, getSong, getSongProgress, getTodayPlan, listSongs, type Source } from './tools'

const TEX = `\\title "Test" \\tempo 120 .
\\track "Lead | Guitar" \\staff {tabs} \\tuning (E4 B3 G3 D3 A2 E2)
\\section "Intro" 0.6.4 3.6.4 5.5.4 7.5.4 | 5.4.8 7.4.8 r.4 (0.1 0.2).2 | \\section "Verse" 1.1.4 1.1.4 1.1.4 1.1.4 | r.1 | 3.3.4 3.3.4 3.3.4 3.3.4`

function texScore(): alphaTab.model.Score {
  const settings = new alphaTab.Settings()
  settings.core.logLevel = alphaTab.LogLevel.None
  const importer = new alphaTab.importer.AlphaTexImporter()
  importer.initFromString(TEX, settings)
  return importer.readScore()
}

const NOW = new Date(2026, 11, 6, 12, 0).getTime()
const DAY = 86_400_000

function song(id: string, title: string, extra: Partial<Song> = {}): Song {
  return {
    id,
    title,
    artist: 'Band',
    fileName: `${title}.gp`,
    size: 1,
    hash: id.padEnd(64, '0'),
    addedAt: NOW - 30 * DAY,
    updatedAt: NOW - 30 * DAY,
    lastOpenedAt: NOW - DAY,
    deletedAt: null,
    settings: defaultSongSettings,
    ...extra,
  }
}

function take(id: string, songId: string, at: number, bars: Record<number, [number, number, number]>, extra: Partial<TakeRecord> = {}): TakeRecord {
  const keys = Object.keys(bars).map(Number)
  const tallies = Object.fromEntries(Object.entries(bars).map(([bar, [scored, missed, offTime]]) => [bar, { scored, missed, offTime }]))
  const scored = Object.values(bars).reduce((sum, [count]) => sum + count, 0)
  const missed = Object.values(bars).reduce((sum, [, count]) => sum + count, 0)
  return {
    id,
    songId,
    at,
    trackIndex: 0,
    speed: 1,
    startBar: Math.min(...keys),
    endBar: Math.max(...keys),
    scored,
    onTime: scored - missed,
    early: 0,
    late: 0,
    missed,
    accuracy: scored ? (scored - missed) / scored : 0,
    bars: tallies,
    trainer: false,
    durationMs: 60_000,
    ...extra,
  }
}

function sourceOf(library: Library): Source {
  const score = texScore()
  return {
    get: async () => library,
    score: async () => score,
    sizes: async (songs) => Object.fromEntries(songs.map((item) => [item.id, { bars: score.masterBars.length, tracks: score.tracks.length, noted: notedBarCounts(score) }])),
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('libraryFromRows', () => {
  it('reads the rows the way devices take them in', () => {
    const kept = song('a', 'Kept')
    const merged = song('b', 'Merged', { deletedAt: NOW, mergedInto: 'a' })
    const gone = song('c', 'Gone', { deletedAt: NOW })
    const record = take('t', 'a', NOW - DAY, { 0: [4, 0, 0] })
    const library = libraryFromRows(
      [kept, merged, gone],
      [
        { id: 't1', songId: 'a', record },
        // Moved when its song was merged: the moved copy counts, once.
        { id: 't2', songId: 'b', record: null },
        { id: 't2.m', songId: 'a', record: { ...record, songId: 'a' } },
        // Not moved yet by any device.
        { id: 't3', songId: 'b', record },
        { id: 't4', songId: 'c', record },
        { id: 't5', songId: 'a', record: null },
        { id: 't6', songId: 'unknown', record },
      ],
    )
    expect(library.songs.map((item) => item.id)).toEqual(['a'])
    expect(library.takes.map((item) => [item.id, item.songId])).toEqual([
      ['t1', 'a'],
      ['t2.m', 'a'],
      ['t3', 'a'],
    ])
  })
})

describe('findSong', () => {
  const songs = [song('one', 'Wish You Were Here', { artist: 'Pink Floyd' }), song('two', 'Wish', { artist: 'Other' }), song('three', 'Here Comes', { artist: 'Pink Floyd' })]
  it('finds by id, exact title, or a unique part', () => {
    expect(findSong(songs, 'two').id).toBe('two')
    expect(findSong(songs, 'wish').id).toBe('two')
    expect(findSong(songs, 'floyd wish').id).toBe('one')
  })
  it('lists the candidates when a name is not enough', () => {
    expect(() => findSong(songs, 'pink floyd')).toThrow(/matches 2 songs/)
    expect(() => findSong(songs, 'nothing like it')).toThrow(/No song/)
  })
})

describe('tools', () => {
  const tune = song('s1', 'Tune')
  const fresh = song('s2', 'Fresh', { addedAt: NOW - DAY })
  const takes = [
    take('a', 's1', NOW - 3 * DAY, { 0: [4, 2, 0], 1: [4, 0, 0] }, { speed: 0.8 }),
    take('b', 's1', NOW - 2 * DAY, { 0: [4, 0, 1], 1: [4, 0, 0], 2: [4, 4, 0] }, { speed: 0.8 }),
    take('c', 's1', NOW - 2 * DAY + 60_000, { 2: [4, 3, 0] }, { speed: 0.8 }),
  ]
  const library: Library = { songs: [tune, fresh], takes, routines: [], routineVersions: new Map(), routinesAvailable: true }
  const source = sourceOf(library)

  it('lists songs most recently practised first, with progress', async () => {
    const result = await listSongs(source, {})
    expect(result.songs.map((item) => item.title)).toEqual(['Tune', 'Fresh'])
    expect(result.songs[0].progress).toMatchObject({ track: 1, bars_with_notes: 4, takes: 3, bars_clean_at_full_tempo: 0 })
    expect(result.songs[1].progress).toBeNull()
  })

  it('describes a song with bars and tracks counted from 1', async () => {
    const result = await getSong(source, { song: 'tune' })
    expect(result).toMatchObject({ bars: 5, tempo_bpm: 120 })
    if (!('tracks' in result)) throw new Error('no tracks')
    expect(result.tracks[0]).toMatchObject({ number: 1, name: 'Guitar — Lead', tuning_low_to_high: 'E2 A2 D3 G3 B3 E4', bars_with_notes: 4, takes: 3 })
    expect(result.sections).toEqual([
      { name: 'Intro', bars: '1–2' },
      { name: 'Verse', bars: '3–5' },
    ])
  })

  it('reports each bar and section of a track', async () => {
    const result = await getSongProgress(source, { song: 'Tune' })
    if (!('bars' in result)) throw new Error('no progress')
    // Bar 1: the first go of its last day was take b, 1 off time of 4.
    expect(result.bars).toEqual([
      { bar: 1, quality_percent: 88, speed_percent: 80, clean_at_full_tempo: undefined },
      { bar: 2, quality_percent: 100, speed_percent: 80, clean_at_full_tempo: undefined },
      { bar: 3, quality_percent: 0, speed_percent: 80, clean_at_full_tempo: undefined },
    ])
    expect(result.not_played_yet).toEqual(['5'])
    expect(result.sections).toMatchObject([
      { name: 'Intro', bars: '1–2', bars_with_notes: 2, played: 2 },
      { name: 'Verse', bars: '3–5', bars_with_notes: 2, played: 1 },
    ])
    expect(result.trouble_bars_recently[0]).toMatchObject({ bar: 3 })
    expect(result.due_for_practice.length).toBeGreaterThan(0)
    expect(result.by_day.map((day) => day.takes)).toEqual([1, 2])
  })

  it('lists takes newest first, optionally for one song', async () => {
    const result = await getPracticeHistory(source, { song: 'tune', days: 3 })
    expect(result.takes.map((item) => item.id)).toEqual(['c', 'b'])
    expect(result.takes[1]).toMatchObject({ bars: '1–3', speed_percent: 80 })
    expect(result.days).toHaveLength(1)
  })

  it("gives today's plan with bars counted from 1", async () => {
    const result = await getTodayPlan(source, { minutes: 25 })
    expect(result.minutes).toBe(20)
    const focus = result.steps.find((step) => step.kind === 'Focus')
    expect(focus?.what).toMatch(/^Bars? \d/)
    expect(result.steps.some((step) => step.kind === 'New' && step.song === 'Fresh')).toBe(true)
  })

  it('shows the tab with string 1 the highest', async () => {
    const text = await getBars(source, { song: 'tune', from: 2, to: 3 })
    expect(text).toContain('Bar 2 · 4/4 · last first go: 100% at 80% speed')
    expect(text).toContain('1/8 s4f5=G3 | 1/8 s4f7=A3 | 1/4 rest | 1/2 s1f0=E4+s2f0=B3')
    expect(text).toContain('Bar 3 · 4/4 · [Verse]')
    expect(text).not.toContain('Bar 4')
  })
})
