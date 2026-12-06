import type { Routine, RoutineStep, RoutineStepKind, Song } from '../src/library/types.ts'
import { randomId } from '../src/lib/ids.ts'
import { clampSpeed, MAX_SPEED, MIN_SPEED } from '../src/lib/format.ts'
import { EXERCISES, exerciseFileName, initialValues } from '../src/exercises/catalogue.ts'
import { completedSteps, STEP_LABEL, stepDetail } from '../src/plan/plan.ts'
import { tracksByInterest } from '../src/player/defaultTrack.ts'
import { barStandings } from '../src/practice/progress.ts'
import { cleanRoutine, MAX_ROUTINE_NAME, MAX_ROUTINE_STEPS, MAX_ROUTINE_TEXT, MAX_STEP_MINUTES, routineMinutes, routinePlanSteps } from '../src/routines/routine.ts'
import type { Library } from './library.ts'
import { findSong, when, type Source } from './tools.ts'

/**
 * Routines Claude makes: steps of songs and exercises that the app follows
 * instead of today's plan. They reach the devices with their next sync.
 * Bars and tracks are given from 1, as everywhere in this server.
 */

export interface RoutineSource extends Source {
  pushRoutines(routines: Routine[]): Promise<void>
}

export interface StepInput {
  song?: string
  exercise?: string
  track?: number
  from_bar?: number
  to_bar?: number
  speed_percent?: number
  minutes: number
  kind?: RoutineStepKind
  note?: string
}

const AUTHOR = 'Claude'
const percent = (share: number) => Math.round(share * 100)

function needRoutines(library: Library): void {
  if (!library.routinesAvailable) {
    throw new Error('The Supabase project has no routines table yet. Run supabase/schema.sql again in the SQL Editor (it is safe to run twice), then try again.')
  }
}

export function findRoutine(routines: Routine[], reference: string): Routine {
  const byId = routines.find((routine) => routine.id === reference)
  if (byId) return byId
  const wanted = reference.toLowerCase().trim()
  const exact = routines.filter((routine) => routine.name.toLowerCase() === wanted)
  if (exact.length === 1) return exact[0]
  const matches = routines.filter((routine) => routine.name.toLowerCase().includes(wanted))
  if (matches.length === 1) return matches[0]
  if (matches.length === 0) throw new Error(`No routine matches "${reference}". list_routines shows them.`)
  throw new Error(`"${reference}" matches ${matches.length} routines; name one by its id:\n${matches.map((routine) => `${routine.name} (id ${routine.id})`).join('\n')}`)
}

/** Turns what Claude asked for into a step, checking it against the song's tab. */
async function makeStep(source: Source, songs: Song[], input: StepInput, index: number): Promise<Omit<RoutineStep, 'id'>> {
  const where = `Step ${index + 1}`
  const minutes = Math.round(input.minutes)
  if (!(minutes >= 1 && minutes <= MAX_STEP_MINUTES)) throw new Error(`${where}: minutes must be from 1 to ${MAX_STEP_MINUTES}.`)
  const note = (input.note ?? '').trim().slice(0, MAX_ROUTINE_TEXT)
  if (input.exercise) {
    if (input.song) throw new Error(`${where}: give a song or an exercise, not both.`)
    const exercise = EXERCISES.find((item) => item.id === input.exercise)
    if (!exercise) throw new Error(`${where}: no exercise "${input.exercise}". list_exercises shows them.`)
    return {
      kind: input.kind ?? 'warmup',
      songId: null,
      title: exercise.name,
      exercise: { id: exercise.id, fileName: exerciseFileName(exercise, initialValues(exercise)) },
      trackIndex: null,
      bars: null,
      speed: null,
      minutes,
      note,
    }
  }
  if (!input.song) throw new Error(`${where}: give a song or an exercise.`)
  const song = findSong(songs, input.song)
  let score
  try {
    score = await source.score(song)
  } catch (error) {
    throw new Error(`${where}: the tab of "${song.title}" could not be read, so the step cannot be checked: ${(error as Error).message}`)
  }
  let trackIndex: number
  if (input.track !== undefined) {
    if (!Number.isInteger(input.track) || input.track < 1 || input.track > score.tracks.length) {
      throw new Error(`${where}: "${song.title}" has tracks 1 to ${score.tracks.length}.`)
    }
    trackIndex = input.track - 1
  } else {
    trackIndex = song.settings.trackIndex ?? tracksByInterest(score)[0]?.index ?? 0
  }
  if (score.tracks[trackIndex]?.staves.every((staff) => staff.isPercussion)) {
    throw new Error(`${where}: track ${trackIndex + 1} of "${song.title}" is drums, which practice cannot score.`)
  }
  let bars: RoutineStep['bars'] = null
  const total = score.masterBars.length
  if (input.from_bar !== undefined || input.to_bar !== undefined) {
    const first = input.from_bar ?? input.to_bar!
    const last = input.to_bar ?? first
    if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first || last > total) {
      throw new Error(`${where}: bars must run forwards within 1 to ${total} for "${song.title}".`)
    }
    bars = { first: first - 1, last: last - 1 }
  }
  let speed: number | null = null
  if (input.speed_percent !== undefined) {
    const share = input.speed_percent / 100
    if (!(share >= MIN_SPEED && share <= MAX_SPEED)) throw new Error(`${where}: speed must be from ${percent(MIN_SPEED)}% to ${percent(MAX_SPEED)}%.`)
    // The player's speed moves in steps of 5%.
    speed = clampSpeed(share)
  }
  return { kind: input.kind ?? 'focus', songId: song.id, title: song.title, trackIndex, bars, speed, minutes, note }
}

/** Gives each step an id that stays the same when the step stays where it is, so what was done today stays done. */
function withIds(steps: Omit<RoutineStep, 'id'>[]): RoutineStep[] {
  const used = new Map<string, number>()
  return steps.map((step) => {
    const base = step.exercise
      ? `x-${step.exercise.id}`
      : `${step.songId}-${step.trackIndex}-${step.bars ? `${step.bars.first}-${step.bars.last}` : 'all'}`
    const count = (used.get(base) ?? 0) + 1
    used.set(base, count)
    return { ...step, id: count > 1 ? `${base}-${count}` : base }
  })
}

async function makeSteps(source: Source, songs: Song[], inputs: StepInput[]): Promise<RoutineStep[]> {
  if (inputs.length === 0) throw new Error('A routine needs at least one step.')
  if (inputs.length > MAX_ROUTINE_STEPS) throw new Error(`A routine has at most ${MAX_ROUTINE_STEPS} steps.`)
  const steps: Omit<RoutineStep, 'id'>[] = []
  for (const [index, input] of inputs.entries()) steps.push(await makeStep(source, songs, input, index))
  return withIds(steps)
}

function checkName(name: string): string {
  const clean = name.trim()
  if (!clean) throw new Error('Give the routine a name.')
  if (clean.length > MAX_ROUTINE_NAME) throw new Error(`Keep the name to ${MAX_ROUTINE_NAME} characters; it is shown in a menu.`)
  return clean
}

/** A routine with what was done today and how its passages stand. */
async function describeRoutine(library: Library, routine: Routine) {
  const now = Date.now()
  const steps = routinePlanSteps(routine, library.songs)
  const done = completedSteps(steps, library.takes, library.songs, now)
  const live = new Set(library.songs.map((song) => song.id))
  return {
    id: routine.id,
    name: routine.name,
    description: routine.description || undefined,
    made_by: routine.author || undefined,
    created: when(routine.createdAt),
    changed: when(routine.updatedAt),
    minutes: routineMinutes(routine),
    done_today: `${done.size} of ${steps.length} steps`,
    steps: routine.steps.map((step, index) => {
      const planStep = steps[index]
      let standing: { last_played: string; quality_percent: number; slowest_speed_percent: number } | undefined
      if (step.songId && step.bars && step.trackIndex !== null) {
        const takes = library.takes.filter((take) => take.songId === step.songId && take.trackIndex === step.trackIndex)
        const inRange = barStandings(takes, step.trackIndex).filter((item) => item.bar >= step.bars!.first && item.bar <= step.bars!.last)
        const last = takes.filter((take) => take.startBar <= step.bars!.last && take.endBar >= step.bars!.first).at(-1)
        if (inRange.length > 0 && last) {
          standing = {
            last_played: when(last.at),
            quality_percent: percent(inRange.reduce((sum, item) => sum + item.quality, 0) / inRange.length),
            slowest_speed_percent: percent(Math.min(...inRange.map((item) => item.speed))),
          }
        }
      }
      return {
        number: index + 1,
        kind: STEP_LABEL[step.kind],
        song: planStep.title,
        song_id: step.songId ?? undefined,
        song_missing: step.songId && !live.has(step.songId) ? true : undefined,
        exercise: step.exercise?.id,
        track: step.trackIndex === null ? undefined : step.trackIndex + 1,
        what: stepDetail(planStep) || 'Whole piece',
        minutes: step.minutes,
        note: step.note || undefined,
        done_today: done.has(planStep.id),
        how_these_bars_stand: standing,
      }
    }),
  }
}

// ---------------------------------------------------------------------------

export async function listRoutines(source: RoutineSource) {
  const library = await source.get()
  needRoutines(library)
  const now = Date.now()
  return {
    routines: library.routines.map((routine) => {
      const steps = routinePlanSteps(routine, library.songs)
      return {
        id: routine.id,
        name: routine.name,
        description: routine.description || undefined,
        made_by: routine.author || undefined,
        steps: steps.length,
        minutes: routineMinutes(routine),
        changed: when(routine.updatedAt),
        done_today: completedSteps(steps, library.takes, library.songs, now).size,
      }
    }),
    note: "In the app a routine is picked from the menu on the practice card, in place of today's plan; each device keeps its own choice.",
  }
}

export async function getRoutine(source: RoutineSource, args: { routine: string }) {
  const library = await source.get()
  needRoutines(library)
  return describeRoutine(library, findRoutine(library.routines, args.routine))
}

export async function createRoutine(source: RoutineSource, args: { name: string; description?: string; steps: StepInput[] }) {
  const library = await source.get()
  needRoutines(library)
  const name = checkName(args.name)
  const now = Date.now()
  const routine = cleanRoutine({
    id: randomId(),
    name,
    description: (args.description ?? '').trim(),
    author: AUTHOR,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    steps: await makeSteps(source, library.songs, args.steps),
  })!
  await source.pushRoutines([routine])
  return {
    created: await describeRoutine(await source.get(), routine),
    note: 'It reaches each device with its next sync: when the app is opened or brought back, or within five minutes.',
  }
}

export async function updateRoutine(
  source: RoutineSource,
  args: { routine: string; name?: string; description?: string; steps?: StepInput[] },
) {
  const library = await source.get()
  needRoutines(library)
  const current = findRoutine(library.routines, args.routine)
  const now = Date.now()
  const routine = cleanRoutine({
    ...current,
    name: args.name === undefined ? current.name : checkName(args.name),
    description: args.description === undefined ? current.description : args.description.trim(),
    steps: args.steps === undefined ? current.steps : await makeSteps(source, library.songs, args.steps),
    updatedAt: Math.max(now, (library.routineVersions.get(current.id) ?? 0) + 1),
  })!
  await source.pushRoutines([routine])
  return { updated: await describeRoutine(await source.get(), routine) }
}

export async function deleteRoutine(source: RoutineSource, args: { routine: string }) {
  const library = await source.get()
  needRoutines(library)
  const current = findRoutine(library.routines, args.routine)
  const now = Date.now()
  await source.pushRoutines([
    { ...current, steps: [], deletedAt: now, updatedAt: Math.max(now, (library.routineVersions.get(current.id) ?? 0) + 1) },
  ])
  return { deleted: current.name, note: 'It goes from each device with its next sync.' }
}

export function listExercises() {
  return {
    exercises: EXERCISES.map((exercise) => ({ id: exercise.id, group: exercise.group, name: exercise.name, about: exercise.about })),
    note: 'A routine step can use one of these by id. It is played with its default settings (key, position and so on), as the daily plan does.',
  }
}
