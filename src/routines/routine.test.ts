import { describe, expect, it } from 'vitest'
import { completedSteps } from '../plan/plan'
import type { TakeRecord } from '../library/types'
import { cleanRoutine, followMerges, mergedSongs, routineMinutes, routinePlanSteps } from './routine'

const routine = cleanRoutine({
  id: 'r',
  name: 'Gig',
  updatedAt: 5,
  steps: [
    { id: 'a', kind: 'warmup', songId: null, title: 'Spider', exercise: { id: 'spider', fileName: 'spider.gp' }, trackIndex: 2, bars: { first: 1, last: 2 }, speed: 0.5, minutes: 3, note: '' },
    { id: 'b', kind: 'focus', songId: 's1', title: 'Old title', trackIndex: 1, bars: { first: 9, last: 4 }, speed: 0.83, minutes: 7.4, note: ' Slow. ' },
    { id: 'b', kind: 'focus', songId: 's1', minutes: 5 },
    { id: 'c', kind: 'jam', songId: 's2', minutes: 0 },
  ],
})!

describe('cleanRoutine', () => {
  it('keeps what makes sense and fixes or drops the rest', () => {
    expect(routine).toMatchObject({ id: 'r', name: 'Gig', description: '', author: '', createdAt: 5, deletedAt: null })
    expect(routine.steps.map((step) => step.id)).toEqual(['a', 'b', 'c'])
    // An exercise has no song, track, bars or tempo of its own.
    expect(routine.steps[0]).toMatchObject({ songId: null, trackIndex: null, bars: null, speed: null })
    expect(routine.steps[1]).toMatchObject({ bars: { first: 4, last: 9 }, speed: 0.85, minutes: 7, note: 'Slow.' })
    expect(routine.steps[2]).toMatchObject({ kind: 'focus', minutes: 1, title: 'Song' })
    expect(routineMinutes(routine)).toBe(11)
  })

  it('refuses records without an id or a time', () => {
    expect(cleanRoutine(null)).toBeNull()
    expect(cleanRoutine({ id: 'x' })).toBeNull()
    expect(cleanRoutine({ updatedAt: 1 })).toBeNull()
  })
})

describe('routinePlanSteps', () => {
  it('follows a routine like the plan, ticked off by takes from today', () => {
    const steps = routinePlanSteps(routine, [{ id: 's1', title: 'New title' }])
    expect(steps.map((step) => [step.id, step.title])).toEqual([
      ['routine:r:a', 'Spider'],
      ['routine:r:b', 'New title'],
      ['routine:r:c', 'Song'],
    ])
    const now = new Date(2026, 11, 6, 12).getTime()
    const take = { id: 't', songId: 's1', at: now - 1000, trackIndex: 1, startBar: 3, endBar: 10 } as TakeRecord
    const done = completedSteps(steps, [take], [{ id: 's1', fileName: 's1.gp' }], now)
    expect([...done]).toEqual(['routine:r:b'])
  })
})

describe('followMerges', () => {
  const song = (id: string, mergedInto?: string, deleted = mergedInto !== undefined) => ({ id, deletedAt: deleted ? 1 : null, ...(mergedInto && { mergedInto }) })

  it('finds the song kept for each one merged, through merges of merges', () => {
    const merged = mergedSongs([song('old', 'mid'), song('mid', 'kept'), song('kept'), song('gone', 'removed'), song('removed', undefined, true)])
    expect([...merged]).toEqual([
      ['old', 'kept'],
      ['mid', 'kept'],
    ])
  })

  it('puts the steps of a merged song on the song kept, and leaves the rest', () => {
    const merged = mergedSongs([song('s1', 's9'), song('s9')])
    const followed = followMerges(routine, merged)
    expect(followed.steps.map((step) => step.songId)).toEqual(routine.steps.map((step) => (step.songId === 's1' ? 's9' : step.songId)))
    expect(followMerges(routine, new Map())).toBe(routine)
    // Takes were moved to the song kept, so they tick the step off there.
    const now = new Date(2026, 11, 6, 12).getTime()
    const steps = routinePlanSteps(followed, [{ id: 's9', title: 'Kept' }])
    expect(steps[1].title).toBe('Kept')
    const take = { id: 't', songId: 's9', at: now - 1000, trackIndex: 1, startBar: 3, endBar: 10 } as TakeRecord
    expect([...completedSteps(steps, [take], [{ id: 's9', fileName: 's9.gp' }], now)]).toEqual(['routine:r:b'])
  })
})
