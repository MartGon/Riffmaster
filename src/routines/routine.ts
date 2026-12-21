import type { PlanStep } from '../plan/plan'
import type { Routine, RoutineStep, RoutineStepKind, Song } from '../library/types'
import { clampSpeed } from '../lib/format'

/**
 * Routines come from other devices and from Claude, so a record is checked
 * before the app uses it: anything malformed is dropped or set to a safe
 * value rather than trusted.
 */

export const MAX_ROUTINE_STEPS = 40
export const MAX_STEP_MINUTES = 60
export const MAX_ROUTINE_NAME = 80
export const MAX_ROUTINE_TEXT = 600
export const MAX_ROUTINE_SPEED = 2
const KINDS: RoutineStepKind[] = ['warmup', 'focus', 'new', 'review']

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const whole = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null)
const time = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null)

function cleanStep(value: unknown): RoutineStep | null {
  if (!isObject(value)) return null
  const id = text(value.id, 64)
  if (!id) return null
  const songId = typeof value.songId === 'string' && value.songId ? value.songId : null
  const exercise =
    isObject(value.exercise) && typeof value.exercise.id === 'string' && typeof value.exercise.fileName === 'string'
      ? { id: value.exercise.id, fileName: value.exercise.fileName }
      : undefined
  // A step plays a song or an exercise, never neither.
  if (!songId && !exercise) return null
  let bars: RoutineStep['bars'] = null
  if (isObject(value.bars)) {
    const first = whole(value.bars.first)
    const last = whole(value.bars.last)
    if (first !== null && last !== null) bars = { first: Math.min(first, last), last: Math.max(first, last) }
  }
  const speed = typeof value.speed === 'number' && Number.isFinite(value.speed) && value.speed > 0 ? Math.min(MAX_ROUTINE_SPEED, clampSpeed(value.speed)) : null
  const minutes = typeof value.minutes === 'number' && Number.isFinite(value.minutes) ? Math.round(value.minutes) : 5
  return {
    id,
    kind: KINDS.includes(value.kind as RoutineStepKind) ? (value.kind as RoutineStepKind) : 'focus',
    songId: exercise ? null : songId,
    title: text(value.title, MAX_ROUTINE_NAME) || (exercise ? 'Exercise' : 'Song'),
    ...(exercise && { exercise }),
    trackIndex: exercise ? null : whole(value.trackIndex),
    bars: exercise ? null : bars,
    speed: exercise ? null : speed,
    minutes: Math.min(MAX_STEP_MINUTES, Math.max(1, minutes)),
    note: text(value.note, MAX_ROUTINE_TEXT),
  }
}

/** A routine as the app can use it, or null if the record is not one. */
export function cleanRoutine(value: unknown): Routine | null {
  if (!isObject(value)) return null
  const id = text(value.id, 64)
  const updatedAt = time(value.updatedAt)
  if (!id || updatedAt === null) return null
  const seen = new Set<string>()
  const steps: RoutineStep[] = []
  for (const item of Array.isArray(value.steps) ? value.steps.slice(0, MAX_ROUTINE_STEPS) : []) {
    const step = cleanStep(item)
    if (!step || seen.has(step.id)) continue
    seen.add(step.id)
    steps.push(step)
  }
  return {
    id,
    name: text(value.name, MAX_ROUTINE_NAME) || 'Routine',
    description: text(value.description, MAX_ROUTINE_TEXT),
    author: text(value.author, 40),
    createdAt: time(value.createdAt) ?? updatedAt,
    updatedAt,
    deletedAt: time(value.deletedAt),
    steps,
  }
}

/**
 * For each song merged into another (the same file added on two devices),
 * the song kept in its place, following merges of merges; only those that
 * end at a song still in the library.
 */
export function mergedSongs(songs: Pick<Song, 'id' | 'deletedAt' | 'mergedInto'>[]): Map<string, string> {
  const byId = new Map(songs.map((song) => [song.id, song]))
  const out = new Map<string, string>()
  for (const song of songs) {
    if (song.deletedAt === null || !song.mergedInto) continue
    let current: (typeof songs)[number] | undefined = song
    for (let hops = 0; current && current.deletedAt !== null && current.mergedInto && hops < 20; hops++) current = byId.get(current.mergedInto)
    if (current && current.deletedAt === null) out.set(song.id, current.id)
  }
  return out
}

/**
 * A routine with each step on the song now kept for the one it was made
 * with: merging two copies of a song moves its takes, but a routine still
 * names the copy that went.
 */
export function followMerges(routine: Routine, merged: Map<string, string>): Routine {
  if (!routine.steps.some((step) => step.songId && merged.has(step.songId))) return routine
  return { ...routine, steps: routine.steps.map((step) => (step.songId && merged.has(step.songId) ? { ...step, songId: merged.get(step.songId)! } : step)) }
}

/** The id a routine's step has among plan steps, which tells it apart from the plan's own. */
export const routineStepId = (routine: Pick<Routine, 'id'>, step: Pick<RoutineStep, 'id'>) => `routine:${routine.id}:${step.id}`

/** A routine's steps, to be followed as the plan's are. A step's song is shown by its current title. */
export function routinePlanSteps(routine: Routine, songs: Pick<Song, 'id' | 'title'>[]): PlanStep[] {
  const titles = new Map(songs.map((song) => [song.id, song.title]))
  return routine.steps.map((step) => ({
    id: routineStepId(routine, step),
    kind: step.kind,
    minutes: step.minutes,
    songId: step.songId,
    title: (step.songId && titles.get(step.songId)) || step.title,
    trackIndex: step.trackIndex,
    bars: step.bars,
    speed: step.speed,
    reason: step.note,
    ...(step.exercise && { exercise: step.exercise }),
  }))
}

export const routineMinutes = (routine: Routine) => routine.steps.reduce((sum, step) => sum + step.minutes, 0)
