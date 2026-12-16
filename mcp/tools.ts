import type * as alphaTab from '@coderline/alphatab'
import type { Song, TakeRecord } from '../src/library/types.ts'
import { allLists, listsOf, songsInList } from '../src/library/lists.ts'
import { splitTrackName } from '../src/lib/trackName.ts'
import { listSections } from '../src/lib/sections.ts'
import {
  barMemories,
  buildPlan,
  completedSteps,
  DEFAULT_PLAN_MINUTES,
  PLAN_MINUTES,
  practiceDay,
  STEP_LABEL,
  stepDetail,
  type SongSizes,
} from '../src/plan/plan.ts'
import { WARMUPS } from '../src/plan/warmups.ts'
import { tracksByInterest } from '../src/player/defaultTrack.ts'
import { scoredBars } from '../src/player/songSize.ts'
import { GM_SOUNDS } from '../src/player/sounds.ts'
import { troubleBars } from '../src/practice/history.ts'
import { barCredit, barStandings, isMastered, practiceStreak, songProgress, weekMinutes } from '../src/practice/progress.ts'
import { timingHabits } from '../src/practice/tendencies.ts'
import type { Library } from './library.ts'

/**
 * What each tool answers, worked out with the app's own code so the
 * figures match what the app shows. Bars and tracks are numbered from 1, as
 * the app shows them; the app stores them from 0.
 */

export interface Source {
  get(): Promise<Library>
  score(song: Song): Promise<alphaTab.model.Score>
  sizes(songs: Song[]): Promise<SongSizes>
}

const DAY_MS = 86_400_000
const EXERCISE = 'Exercise'
const MAX_BARS_SHOWN = 16

const percent = (share: number) => Math.round(share * 100)
const pad = (value: number) => String(value).padStart(2, '0')

/** A moment in local time, as "2026-12-05 21:14". */
export function when(at: number): string {
  const date = new Date(at)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** A practice day (which ends at 4 in the morning) as its date. */
const dayDate = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10)

/** Bars counted from 0, shown from 1: "9–12", or "9" for one bar. */
const barRange = (first: number, last: number) => (first === last ? `${first + 1}` : `${first + 1}–${last + 1}`)

const minutes = (ms: number) => Math.round(ms / 6000) / 10

/** Consecutive bars as ranges, such as "1–4, 9, 12–13". */
function ranges(bars: number[]): string[] {
  const sorted = [...new Set(bars)].sort((a, b) => a - b)
  const out: string[] = []
  for (let i = 0; i < sorted.length; ) {
    let j = i
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++
    out.push(barRange(sorted[i], sorted[j]))
    i = j + 1
  }
  return out
}

const simple = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim()

/** The song a reference names: its id, its title, or a part of "artist title". */
export function findSong(songs: Song[], reference: string): Song {
  const byId = songs.find((song) => song.id === reference)
  if (byId) return byId
  const wanted = simple(reference)
  if (!wanted) throw new Error('Name a song: its title, part of it, or its id.')
  const exact = songs.filter((song) => simple(song.title) === wanted)
  if (exact.length === 1) return exact[0]
  const matches = songs.filter((song) => simple(`${song.artist} ${song.title}`).includes(wanted) || simple(`${song.title} ${song.artist}`).includes(wanted))
  if (matches.length === 1) return matches[0]
  if (matches.length === 0) throw new Error(`No song in the library matches "${reference}". list_songs shows them all.`)
  const shown = matches.slice(0, 10).map((song) => `${song.title} — ${song.artist} (id ${song.id})`)
  throw new Error(`"${reference}" matches ${matches.length} songs; name one by its id:\n${shown.join('\n')}`)
}

function takesBySong(takes: TakeRecord[]): Map<string, TakeRecord[]> {
  const out = new Map<string, TakeRecord[]>()
  for (const take of takes) {
    const list = out.get(take.songId) ?? []
    list.push(take)
    out.set(take.songId, list)
  }
  return out
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const pitchName = (midi: number) => `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`

function trackName(score: alphaTab.model.Score | null, index: number): string {
  const track = score?.tracks[index]
  if (!track) return `Track ${index + 1}`
  const { label, context } = splitTrackName(track.name)
  return [label || `Track ${index + 1}`, context].filter(Boolean).join(' — ')
}

async function tryScore(source: Source, song: Song): Promise<{ score: alphaTab.model.Score | null; problem: string | null }> {
  try {
    return { score: await source.score(song), problem: null }
  } catch (error) {
    return { score: null, problem: `The tab could not be read: ${(error as Error).message}` }
  }
}

function trackIndexFrom(score: alphaTab.model.Score | null, track: number | undefined): number | undefined {
  if (track === undefined) return undefined
  if (!Number.isInteger(track) || track < 1 || (score && track > score.tracks.length)) {
    throw new Error(`There is no track ${track}${score ? `; the song has ${score.tracks.length}` : ''}.`)
  }
  return track - 1
}

function progressSummary(progress: ReturnType<typeof songProgress>) {
  if (!progress) return null
  return {
    track: progress.trackIndex + 1,
    mastery_percent: percent(progress.mastery),
    bars_clean_at_full_tempo: progress.mastered,
    bars_still_learning: progress.learning,
    bars_with_notes: progress.total,
    takes: progress.takes,
    last_practised: when(progress.lastAt),
  }
}

// ---------------------------------------------------------------------------

export async function listSongs(source: Source, args: { query?: string; list?: string; include_exercises?: boolean }) {
  const library = await source.get()
  let songs = library.songs.filter((song) => args.include_exercises || song.artist !== EXERCISE)
  if (args.list) {
    const name = library.songs.flatMap((song) => Object.keys(listsOf(song))).find((list) => simple(list) === simple(args.list!))
    if (!name) throw new Error(`There is no list called "${args.list}". Lists: ${allLists(library.songs).map((list) => list.name).join(', ') || 'none'}.`)
    songs = songsInList(songs, name)
  }
  if (args.query) {
    const wanted = simple(args.query)
    songs = songs.filter((song) => simple(`${song.artist} ${song.title} ${song.fileName}`).includes(wanted))
  }
  const bySong = takesBySong(library.takes)
  const sizes = await source.sizes(songs.filter((song) => bySong.has(song.id)))
  const rows = songs.map((song) => {
    const takes = bySong.get(song.id) ?? []
    const progress = takes.length > 0 ? songProgress(takes, sizes[song.id]) : null
    return {
      id: song.id,
      title: song.title,
      artist: song.artist,
      lists: Object.keys(listsOf(song)),
      added: when(song.addedAt),
      takes: takes.length,
      progress: progressSummary(progress),
      lastAt: progress?.lastAt ?? 0,
    }
  })
  if (!args.list) rows.sort((a, b) => b.lastAt - a.lastAt || a.title.localeCompare(b.title))
  return {
    songs: rows.map(({ lastAt: _lastAt, ...row }) => row),
    lists: allLists(library.songs.filter((song) => song.artist !== EXERCISE)),
    note: 'Mastery counts each bar with notes by how cleanly and how near the written tempo it went on the first go of the last day it was practised.',
  }
}

export async function getSong(source: Source, args: { song: string }) {
  const library = await source.get()
  const song = findSong(library.songs, args.song)
  const { score, problem } = await tryScore(source, song)
  const takes = library.takes.filter((take) => take.songId === song.id)
  const settings = song.settings
  const appSettings = {
    speed_percent: percent(settings.speed),
    track_shown: settings.trackIndex === null ? 'chosen by the app' : settings.trackIndex + 1,
    pitch_shift_semitones: settings.pitch ?? 0,
    guitar_setups: Object.fromEntries(
      Object.entries(settings.setups ?? {}).map(([index, setup]) => [
        `track ${Number(index) + 1}`,
        { capo: setup.capo ?? 0, string_shifts_high_to_low: setup.strings ?? [] },
      ]),
    ),
    // Sounds the player chose in the app in place of the file's.
    track_sounds: Object.fromEntries(
      Object.entries(settings.sounds ?? {}).map(([index, program]) => [`track ${Number(index) + 1}`, GM_SOUNDS[program] ?? `program ${program}`]),
    ),
  }
  const base = { id: song.id, title: song.title, artist: song.artist, file: song.fileName, added: when(song.addedAt), lists: Object.keys(listsOf(song)), app_settings: appSettings }
  if (!score) return { ...base, problem }

  const masterBars = score.masterBars
  const signatures: { from_bar: number; signature: string }[] = []
  const tempos: { bar: number; bpm: number }[] = []
  for (const bar of masterBars) {
    const signature = `${bar.timeSignatureNumerator}/${bar.timeSignatureDenominator}`
    if (signatures[signatures.length - 1]?.signature !== signature) signatures.push({ from_bar: bar.index + 1, signature })
    for (const automation of bar.tempoAutomations ?? []) {
      const bpm = Math.round(automation.value)
      if (tempos[tempos.length - 1]?.bpm !== bpm) tempos.push({ bar: bar.index + 1, bpm })
    }
  }
  const scored = scoredBars(score)
  const preferred = tracksByInterest(score)[0]?.index
  const tracks = score.tracks.map((track) => {
    const staff = track.staves[0]
    const percussion = track.staves.some((item) => item.isPercussion)
    const tuning = !percussion && staff?.tuning.length ? [...staff.tuning].reverse().map(pitchName) : []
    return {
      number: track.index + 1,
      name: trackName(score, track.index),
      kind: percussion ? 'drums' : tuning.length ? `${tuning.length}-string` : 'other',
      tuning_low_to_high: tuning.join(' ') || undefined,
      bars_with_notes: scored.get(track.index)?.size ?? 0,
      takes: takes.filter((take) => take.trackIndex === track.index).length,
      opens_on: (settings.trackIndex ?? preferred) === track.index || undefined,
    }
  })
  const sections = listSections(
    masterBars.map((bar) => ({ index: bar.index, section: bar.section ? { text: bar.section.text, marker: bar.section.marker } : null })),
  ).map((section) => ({ name: section.name, bars: barRange(section.startBar, section.endBar) }))
  return {
    ...base,
    tab_title: score.title || undefined,
    bars: masterBars.length,
    tempo_bpm: Math.round(score.tempo),
    tempo_changes: tempos.length > 1 ? tempos : undefined,
    time_signatures: signatures,
    tracks,
    sections,
  }
}

export async function getSongProgress(source: Source, args: { song: string; track?: number }) {
  const library = await source.get()
  const song = findSong(library.songs, args.song)
  const takes = library.takes.filter((take) => take.songId === song.id)
  if (takes.length === 0) return { song: song.title, practised: false, note: 'No practice takes for this song yet.' }
  const { score, problem } = await tryScore(source, song)
  const size = score ? (await source.sizes([song]))[song.id] : undefined
  const progress = songProgress(takes, size, trackIndexFrom(score, args.track))
  if (!progress) return { song: song.title, practised: false, note: `No practice takes on track ${args.track}.`, tracks_practised: [...new Set(takes.map((take) => take.trackIndex + 1))] }
  const track = progress.trackIndex
  const own = takes.filter((take) => take.trackIndex === track)
  const standings = barStandings(own, track).filter((standing) => !size || standing.bar < size.bars)
  const standingOf = new Map(standings.map((standing) => [standing.bar, standing]))
  const noted = score ? (scoredBars(score).get(track) ?? new Set<number>()) : null

  const sections = score
    ? listSections(score.masterBars.map((bar) => ({ index: bar.index, section: bar.section ? { text: bar.section.text, marker: bar.section.marker } : null }))).map((section) => {
        const bars = [...(noted ?? [])].filter((bar) => bar >= section.startBar && bar <= section.endBar)
        const played = bars.flatMap((bar) => (standingOf.has(bar) ? [standingOf.get(bar)!] : []))
        return {
          name: section.name,
          bars: barRange(section.startBar, section.endBar),
          bars_with_notes: bars.length,
          played: played.length,
          clean_at_full_tempo: played.filter(isMastered).length,
          mastery_percent: bars.length ? percent(played.reduce((sum, standing) => sum + barCredit(standing), 0) / bars.length) : null,
          slowest_speed_percent: played.length ? percent(Math.min(...played.map((standing) => standing.speed))) : null,
        }
      })
    : undefined

  const today = practiceDay(Date.now())
  const due = barMemories(own, today).filter((memory) => memory.dueDay <= today && (!size || memory.bar < size.bars))
  const dueGroups: { bars: string; suggested_speed_percent: number; first_go_quality_percent: number }[] = []
  const sortedDue = [...due].sort((a, b) => a.bar - b.bar)
  for (let i = 0; i < sortedDue.length; ) {
    let j = i
    while (j + 1 < sortedDue.length && sortedDue[j + 1].bar === sortedDue[j].bar + 1) j++
    const group = sortedDue.slice(i, j + 1)
    dueGroups.push({
      bars: barRange(group[0].bar, group[group.length - 1].bar),
      suggested_speed_percent: percent(Math.min(...group.map((memory) => memory.speed))),
      first_go_quality_percent: percent(group.reduce((sum, memory) => sum + memory.quality, 0) / group.length),
    })
    i = j + 1
  }

  const days = new Map<number, TakeRecord[]>()
  for (const take of own) {
    const day = practiceDay(take.at)
    days.set(day, [...(days.get(day) ?? []), take])
  }
  const trend = [...days.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([day, list]) => ({
      date: dayDate(day),
      takes: list.length,
      minutes: minutes(list.reduce((sum, take) => sum + (take.durationMs ?? 0), 0)),
      first_take: `${percent(list[0].accuracy)}% at ${percent(list[0].speed)}% speed, bars ${barRange(list[0].startBar, list[0].endBar)}`,
      best_accuracy_percent: percent(Math.max(...list.map((take) => take.accuracy))),
      fastest_speed_percent: percent(Math.max(...list.map((take) => take.speed))),
    }))

  return {
    song: song.title,
    track: { number: track + 1, name: trackName(score, track) },
    other_tracks_practised: [...new Set(takes.map((take) => take.trackIndex))].filter((index) => index !== track).map((index) => index + 1),
    summary: progressSummary(progress),
    sections,
    bars: standings.map((standing) => ({
      bar: standing.bar + 1,
      quality_percent: percent(standing.quality),
      speed_percent: percent(standing.speed),
      clean_at_full_tempo: isMastered(standing) || undefined,
    })),
    not_played_yet: noted ? ranges([...noted].filter((bar) => !standingOf.has(bar))) : undefined,
    due_for_practice: dueGroups,
    trouble_bars_recently: troubleBars(own).map((bar) => ({
      bar: bar.bar + 1,
      wrong_percent: percent(bar.trouble),
      notes: bar.scored,
      missed: bar.missed,
      off_time: bar.offTime,
    })),
    timing_habits: timingHabits(takes).map((habit) => ({ finding: habit.text, tip: habit.tip, notes: habit.notes })),
    by_day: trend,
    problem: problem ?? undefined,
    note:
      'quality is the first go of the last day each bar was practised (a mistimed note counts half). due_for_practice is what the spaced-repetition schedule asks for as of the start of today.',
  }
}

function takeRow(take: TakeRecord, titles: Map<string, string>) {
  return {
    id: take.id,
    when: when(take.at),
    song: titles.get(take.songId) ?? take.songId,
    track: take.trackIndex + 1,
    bars: barRange(take.startBar, take.endBar),
    speed_percent: percent(take.speed),
    accuracy_percent: percent(take.accuracy),
    notes: { scored: take.scored, on_time: take.onTime, early: take.early, late: take.late, missed: take.missed },
    minutes: take.durationMs === undefined ? undefined : minutes(take.durationMs),
    speed_trainer: take.trainer || undefined,
    timing_only: take.rhythm || undefined,
  }
}

export async function getPracticeHistory(source: Source, args: { song?: string; days?: number; limit?: number }) {
  const library = await source.get()
  const titles = new Map(library.songs.map((song) => [song.id, song.title]))
  const days = Math.max(1, Math.min(args.days ?? 14, 3650))
  const limit = Math.max(1, Math.min(args.limit ?? 50, 500))
  const since = practiceDay(Date.now()) - days + 1
  let takes = library.takes.filter((take) => practiceDay(take.at) >= since)
  const song = args.song ? findSong(library.songs, args.song) : null
  if (song) takes = takes.filter((take) => take.songId === song.id)
  const byDay = new Map<number, TakeRecord[]>()
  for (const take of takes) {
    const day = practiceDay(take.at)
    byDay.set(day, [...(byDay.get(day) ?? []), take])
  }
  const newest = [...takes].reverse()
  return {
    period: `last ${days} practice day${days === 1 ? '' : 's'}`,
    song: song?.title,
    total_takes: takes.length,
    total_minutes: minutes(takes.reduce((sum, take) => sum + (take.durationMs ?? 0), 0)),
    days: [...byDay.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([day, list]) => ({
        date: dayDate(day),
        takes: list.length,
        minutes: minutes(list.reduce((sum, take) => sum + (take.durationMs ?? 0), 0)),
        songs: [...new Set(list.map((take) => titles.get(take.songId) ?? take.songId))],
      })),
    takes: newest.slice(0, limit).map((take) => takeRow(take, titles)),
    more_takes_not_shown: newest.length > limit ? newest.length - limit : undefined,
    note: 'A practice day ends at 4 in the morning. accuracy is the share of scored notes played; early and late notes count as played.',
  }
}

export async function getTake(source: Source, args: { id: string }) {
  const library = await source.get()
  const take = library.takes.find((item) => item.id === args.id)
  if (!take) throw new Error(`No take with id ${args.id}.`)
  const titles = new Map(library.songs.map((song) => [song.id, song.title]))
  const timing = take.timing
  const group = (name: string, value: { n: number; ms: number } | undefined) =>
    value ? { [name]: { notes: value.n, ms_against_steady_notes: Math.round(value.ms) } } : {}
  return {
    ...takeRow(take, titles),
    song_id: take.songId,
    bars_detail: Object.entries(take.bars)
      .map(([bar, tally]) => ({ bar: Number(bar) + 1, scored: tally.scored, missed: tally.missed, off_time: tally.offTime }))
      .sort((a, b) => a.bar - b.bar),
    timing: timing
      ? {
          ...group('string_changes', timing.stringChange),
          ...group('position_shifts', timing.shift),
          ...group('fast_notes', timing.fast),
          ...(timing.bias ? { against_the_beat: { notes: timing.bias.n, ms: timing.bias.ms } } : {}),
        }
      : undefined,
    note: 'Positive ms is late, negative early.',
  }
}

export async function getOverview(source: Source) {
  const library = await source.get()
  const now = Date.now()
  const today = practiceDay(now)
  const bySong = takesBySong(library.takes)
  const recent = library.songs.filter((song) => (bySong.get(song.id) ?? []).some((take) => practiceDay(take.at) > today - 28))
  const sizes = await source.sizes(recent)
  const last28 = new Map<number, TakeRecord[]>()
  for (const take of library.takes) {
    const day = practiceDay(take.at)
    if (day > today - 28) last28.set(day, [...(last28.get(day) ?? []), take])
  }
  return {
    today: dayDate(today),
    streak_days: practiceStreak(library.takes, now),
    minutes_last_7_days: weekMinutes(library.takes, now),
    songs_in_library: library.songs.filter((song) => song.artist !== EXERCISE).length,
    total_takes: library.takes.length,
    first_take: library.takes[0] ? when(library.takes[0].at) : null,
    last_28_days: [...last28.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([day, list]) => ({ date: dayDate(day), takes: list.length, minutes: minutes(list.reduce((sum, take) => sum + (take.durationMs ?? 0), 0)) })),
    songs_practised_last_28_days: recent
      .map((song) => ({ song, progress: songProgress(bySong.get(song.id)!, sizes[song.id]) }))
      .sort((a, b) => (b.progress?.lastAt ?? 0) - (a.progress?.lastAt ?? 0))
      .map(({ song, progress }) => ({ id: song.id, title: song.title, artist: song.artist, progress: progressSummary(progress) })),
    timing_habits: timingHabits(library.takes).map((habit) => ({ finding: habit.text, tip: habit.tip, notes: habit.notes })),
  }
}

export async function getTodayPlan(source: Source, args: { minutes?: number }) {
  const library = await source.get()
  const now = Date.now()
  const wanted = args.minutes ?? DEFAULT_PLAN_MINUTES
  const length = PLAN_MINUTES.reduce((best, option) => (Math.abs(option - wanted) < Math.abs(best - wanted) ? option : best))
  const practised = new Set(library.takes.map((take) => take.songId))
  const sizes = await source.sizes(library.songs.filter((song) => practised.has(song.id)))
  const steps = buildPlan(library.songs, library.takes, now, length, WARMUPS, sizes)
  const done = completedSteps(steps, library.takes, library.songs, now)
  return {
    date: dayDate(practiceDay(now)),
    minutes: length,
    steps: steps.map((step) => ({
      kind: STEP_LABEL[step.kind],
      minutes: step.minutes,
      song: step.title,
      song_id: step.songId ?? undefined,
      track: step.trackIndex === null ? undefined : step.trackIndex + 1,
      what: stepDetail(step) || undefined,
      why: step.reason,
      done_today: done.has(step.id),
    })),
    note: `The plan the app builds for a ${length}-minute session (it offers ${PLAN_MINUTES.join(', ')} minutes). Steps passed over in the app are kept on that device only and still show here.`,
  }
}

// ---------------------------------------------------------------------------

function durationText(beat: alphaTab.model.Beat): string {
  const value = beat.duration as number
  let text = value >= 1 ? `1/${value}` : `${-value}/1`
  text += '.'.repeat(beat.dots)
  if (beat.hasTuplet) text += `t${beat.tupletNumerator}`
  return text
}

function noteText(note: alphaTab.model.Note, strings: number): string {
  const marks: string[] = []
  if (note.isTieDestination) marks.push('tied')
  if (note.isDead) marks.push('x')
  if (note.isHammerPullOrigin) marks.push('h/p')
  if ((note.slideOutType as number) !== 0) marks.push('slide')
  if (note.hasBend) marks.push('bend')
  if ((note.vibrato as number) !== 0) marks.push('vib')
  if (note.isPalmMute) marks.push('pm')
  if ((note.harmonicType as number) !== 0) marks.push('harm')
  const string = strings - note.string + 1
  return `s${string}f${note.fret}=${pitchName(note.realValue)}${marks.length ? `(${marks.join(',')})` : ''}`
}

export async function getBars(source: Source, args: { song: string; track?: number; from: number; to?: number }) {
  const library = await source.get()
  const song = findSong(library.songs, args.song)
  const score = await source.score(song)
  const index = trackIndexFrom(score, args.track) ?? song.settings.trackIndex ?? tracksByInterest(score)[0]?.index ?? 0
  const track = score.tracks[index]
  const staff = track.staves.find((item) => item.tuning.length > 0 && !item.isPercussion)
  if (!staff) throw new Error(`Track ${index + 1} (${trackName(score, index)}) has no strings to show as tab.`)
  const total = score.masterBars.length
  const first = Math.max(1, Math.floor(args.from))
  if (first > total) throw new Error(`The song has ${total} bars.`)
  const last = Math.min(total, Math.floor(args.to ?? first + 7), first + MAX_BARS_SHOWN - 1)
  const strings = staff.tuning.length
  const takes = library.takes.filter((take) => take.songId === song.id && take.trackIndex === index)
  const standing = new Map(barStandings(takes, index).map((item) => [item.bar, item]))
  const sections = listSections(
    score.masterBars.map((bar) => ({ index: bar.index, section: bar.section ? { text: bar.section.text, marker: bar.section.marker } : null })),
  )
  const lines = [
    `${song.title} — ${song.artist}, track ${index + 1}: ${trackName(score, index)}`,
    `Tuning, string 1 (highest) to ${strings}: ${staff.tuning.map(pitchName).join(' ')}. Notes are sN fF=pitch, as written in the tab (capo and retuning set in the app are not applied).`,
    `Durations: 1/8 is an eighth note, a dot adds half, tN is a tuplet. Marks: h/p hammer-on or pull-off to the next note, x muted, pm palm mute, vib vibrato.`,
    '',
  ]
  for (let bar = first - 1; bar <= last - 1; bar++) {
    const master = score.masterBars[bar]
    const section = sections.find((item) => item.startBar === bar)
    const known = standing.get(bar)
    const head = [
      `Bar ${bar + 1}`,
      `${master.timeSignatureNumerator}/${master.timeSignatureDenominator}`,
      section ? `[${section.name}]` : '',
      known ? `last first go: ${percent(known.quality)}% at ${percent(known.speed)}% speed` : '',
    ].filter(Boolean)
    lines.push(head.join(' · '))
    const voices = staff.bars[bar]?.voices.filter((voice) => !voice.isEmpty) ?? []
    if (voices.length === 0) lines.push('  (empty)')
    voices.forEach((voice, number) => {
      const beats = voice.beats.map((beat) => {
        const grace = beat.graceType !== 0 ? 'grace ' : ''
        if (beat.isRest || beat.notes.length === 0) return `${durationText(beat)} rest`
        return `${grace}${durationText(beat)} ${beat.notes.map((note) => noteText(note, strings)).join('+')}`
      })
      lines.push(`  ${voices.length > 1 ? `voice ${number + 1}: ` : ''}${beats.join(' | ')}`)
    })
  }
  if (last < Math.min(total, Math.floor(args.to ?? last))) lines.push('', `Shown up to bar ${last}: at most ${MAX_BARS_SHOWN} bars at a time.`)
  return lines.join('\n')
}
