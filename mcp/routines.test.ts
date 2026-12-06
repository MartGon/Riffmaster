import * as alphaTab from '@coderline/alphatab'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultSongSettings, type Routine, type Song, type TakeRecord } from '../src/library/types'
import { libraryFromRows } from './library'
import { createRoutine, deleteRoutine, getRoutine, listRoutines, updateRoutine, type RoutineSource } from './routines'

const TEX = `\\title "Test" \\tempo 120 .
\\track "Guitar" \\staff {tabs} \\tuning (E4 B3 G3 D3 A2 E2)
0.6.4 3.6.4 5.5.4 7.5.4 | 5.4.8 7.4.8 r.4 (0.1 0.2).2 | 1.1.4 1.1.4 1.1.4 1.1.4 | r.1 | 3.3.4 3.3.4 3.3.4 3.3.4`

const NOW = new Date(2026, 11, 6, 12, 0).getTime()

function texScore(): alphaTab.model.Score {
  const settings = new alphaTab.Settings()
  settings.core.logLevel = alphaTab.LogLevel.None
  const importer = new alphaTab.importer.AlphaTexImporter()
  importer.initFromString(TEX, settings)
  return importer.readScore()
}

const tune: Song = {
  id: 's1',
  title: 'Tune',
  artist: 'Band',
  fileName: 'tune.gp',
  size: 1,
  hash: 'a'.repeat(64),
  addedAt: 0,
  updatedAt: 0,
  lastOpenedAt: 0,
  deletedAt: null,
  settings: defaultSongSettings,
}

/** Supabase as the MCP server sees it, with the rule that the newer version of a routine wins. */
function fakeSource(takes: TakeRecord[] = [], table = true) {
  const rows = new Map<string, { id: string; updatedAt: number; record: Routine }>()
  const score = texScore()
  const source: RoutineSource = {
    get: async () => libraryFromRows([tune], takes.map((take) => ({ id: take.id, songId: take.songId, record: take })), table ? [...rows.values()] : null),
    score: async () => score,
    sizes: async () => ({}),
    pushRoutines: async (routines) => {
      for (const routine of routines) {
        const known = rows.get(routine.id)
        if (!known || known.updatedAt < routine.updatedAt) rows.set(routine.id, { id: routine.id, updatedAt: routine.updatedAt, record: structuredClone(routine) })
      }
    },
  }
  return { source, rows }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('routines', () => {
  it('makes a routine of passages and exercises, checked against the tab', async () => {
    const { source, rows } = fakeSource()
    const { created } = await createRoutine(source, {
      name: ' Gig prep ',
      description: 'For Friday.',
      steps: [
        { exercise: 'spider', minutes: 3 },
        { song: 'tune', from_bar: 2, to_bar: 3, speed_percent: 83, minutes: 8, note: 'Even eighths.' },
        { song: 'Tune', minutes: 5, kind: 'review' },
      ],
    })
    const [stored] = [...rows.values()].map((row) => row.record)
    expect(stored).toMatchObject({ name: 'Gig prep', author: 'Claude', createdAt: NOW, updatedAt: NOW, deletedAt: null })
    expect(stored.steps).toEqual([
      expect.objectContaining({ id: 'x-spider', kind: 'warmup', songId: null, exercise: expect.objectContaining({ id: 'spider' }) }),
      // Bars from 1 are kept from 0, the speed in the player's steps, and the track the app would open.
      { id: 's1-0-1-2', kind: 'focus', songId: 's1', title: 'Tune', trackIndex: 0, bars: { first: 1, last: 2 }, speed: 0.85, minutes: 8, note: 'Even eighths.' },
      expect.objectContaining({ id: 's1-0-all', kind: 'review', bars: null, speed: null }),
    ])
    expect(created.minutes).toBe(16)
    expect(created.steps[1]).toMatchObject({ number: 2, what: 'Bars 2–3 · 85% tempo', done_today: false })
  })

  it('refuses steps that do not fit the song', async () => {
    const { source, rows } = fakeSource()
    await expect(createRoutine(source, { name: 'x', steps: [{ song: 'tune', from_bar: 4, to_bar: 9, minutes: 5 }] })).rejects.toThrow(/Step 1: bars must run forwards within 1 to 5/)
    await expect(createRoutine(source, { name: 'x', steps: [{ song: 'tune', track: 2, minutes: 5 }] })).rejects.toThrow(/tracks 1 to 1/)
    await expect(createRoutine(source, { name: 'x', steps: [{ song: 'tune', speed_percent: 300, minutes: 5 }] })).rejects.toThrow(/speed/)
    await expect(createRoutine(source, { name: 'x', steps: [{ exercise: 'nope', minutes: 5 }] })).rejects.toThrow(/list_exercises/)
    await expect(createRoutine(source, { name: 'x', steps: [{ minutes: 5 }] })).rejects.toThrow(/a song or an exercise/)
    await expect(createRoutine(source, { name: '  ', steps: [{ song: 'tune', minutes: 5 }] })).rejects.toThrow(/name/)
    expect(rows.size).toBe(0)
  })

  it('ticks off a step from a take today that covers its bars, and keeps it ticked when the routine changes around it', async () => {
    const take: TakeRecord = {
      id: 't1', songId: 's1', at: NOW - 60_000, trackIndex: 0, speed: 0.85, startBar: 0, endBar: 3,
      scored: 8, onTime: 7, early: 0, late: 1, missed: 0, accuracy: 1, bars: { 1: { scored: 4, missed: 0, offTime: 1 }, 2: { scored: 4, missed: 0, offTime: 0 } }, trainer: false,
    }
    const { source } = fakeSource([take])
    await createRoutine(source, { name: 'Daily', steps: [{ song: 'tune', from_bar: 2, to_bar: 3, minutes: 5 }] })
    let routine = await getRoutine(source, { routine: 'daily' })
    expect(routine.done_today).toBe('1 of 1 steps')
    expect(routine.steps[0].how_these_bars_stand).toMatchObject({ quality_percent: 94, slowest_speed_percent: 85 })

    vi.setSystemTime(NOW + 1000)
    await updateRoutine(source, { routine: 'Daily', steps: [{ song: 'tune', from_bar: 2, to_bar: 3, speed_percent: 90, minutes: 6 }, { song: 'tune', from_bar: 5, minutes: 4 }] })
    routine = await getRoutine(source, { routine: 'Daily' })
    expect(routine.steps.map((step) => step.done_today)).toEqual([true, false])
    expect((await listRoutines(source)).routines).toMatchObject([{ name: 'Daily', steps: 2, minutes: 10, done_today: 1 }])
  })

  it('deletes a routine with a marker newer than the routine', async () => {
    const { source, rows } = fakeSource()
    await createRoutine(source, { name: 'Old', steps: [{ song: 'tune', minutes: 5 }] })
    await deleteRoutine(source, { routine: 'Old' })
    expect((await listRoutines(source)).routines).toEqual([])
    expect([...rows.values()][0].record).toMatchObject({ deletedAt: NOW, updatedAt: NOW + 1, steps: [] })
  })

  it('says what to do when the project has no routines table yet', async () => {
    const { source } = fakeSource([], false)
    await expect(listRoutines(source)).rejects.toThrow(/schema.sql/)
  })
})
