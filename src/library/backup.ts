import { cleanResults, loadChordSwap, mergeResults, saveChordSwap, type SwapResult } from '../exercises/chordSwap'
import { loadFindNote, mergeBest, saveFindNote } from '../exercises/findNote'
import { clampSpeed } from '../lib/format'
import { MAX_VOLUME } from '../lib/prefs'
import { sha256 } from '../lib/ids'
import { BUILD_VERSION } from '../lib/version'
import { readZip, writeZip, ZipError, type ZipEntry, type ZipFile } from '../lib/zip'
import { cleanMixes } from '../player/mixes'
import { cleanRecordingSettings, MAX_RECORDING_VOLUME } from '../recording/settings'
import { MAX_OFFSET_MS } from '../recording/offset'
import { cleanRoutine } from '../routines/routine'
import {
  db,
  markRoutine,
  markSong,
  markTake,
  MAX_RECORDING_BYTES,
  MAX_RECORDINGS,
  noteLocalChange,
  originalKey,
  saveRecording,
  saveSongAudio,
} from './db'
import { listsOf, mergeLists, sameLists } from './lists'
import { cleanSounds } from '../player/sounds'
import { followMerges, mergedSongs } from '../routines/routine'
import type { BarTally, Routine, Song, SongAudioInfo, SongSettings, TakeRecord, TakeRecording, TimingGroup, TimingTally } from './types'

/**
 * A backup of the library as one ZIP file: the tabs, as they are and as they
 * were before editing, the practice history, routines and, if chosen, the
 * recordings of takes, with a JSON file saying what belongs to what. The tabs
 * keep their own names, so the file can also be unzipped to get them back.
 *
 * Restoring adds what this device does not have and never overwrites what it
 * has: a song already here keeps its file, settings and history, and only
 * joins the lists it was on in the backup. Settings that belong to a device,
 * such as the input and its delay, are not in a backup.
 */

export const BACKUP_FORMAT = 'riffmaster-backup'
export const BACKUP_VERSION = 1
const MANIFEST = 'riffmaster-backup.json'

interface BackupSong extends Song {
  /** Where the tab is in the archive. */
  file: string
  /** Where the file it had before its first edit is, if it was edited. */
  original?: string
}

interface BackupRecording extends Omit<TakeRecording, 'wav'> {
  file: string
}

/** A song's own recording, to play along with, and its version without guitar if it has one. */
interface BackupSongAudio {
  songId: string
  name: string
  type: string
  file: string
  /** Missing in backups made before there were versions without guitar. */
  backing?: { name: string; type: string; file: string; offsetMs: number }
}

interface Manifest {
  format: typeof BACKUP_FORMAT
  version: number
  createdAt: number
  app: string
  songs: BackupSong[]
  takes: TakeRecord[]
  routines: Routine[]
  recordings: BackupRecording[]
  /** Missing in backups made before songs had recordings. */
  songAudio: BackupSongAudio[]
  /** Best scores in Find the note, by game. */
  findNoteBest: Record<string, number>
  /** Results of Chord swap. Missing in backups made before it. */
  chordSwaps: SwapResult[]
}

export interface BackupSummary {
  songs: number
  takes: number
  routines: number
  recordings: number
  /** Size of the tabs, without the originals of edited ones. */
  tabBytes: number
  recordingBytes: number
  /** Songs' own recordings, to play along with; their size counts the versions without guitar. */
  songAudio: number
  songAudioBytes: number
}

/** What a backup of the library would hold now. */
export async function backupSummary(): Promise<BackupSummary> {
  const tx = (await db()).transaction(['songs', 'takes', 'routines', 'recordings', 'songAudio', 'songBacking'])
  const songs = (await tx.objectStore('songs').getAll()).filter((song) => song.deletedAt === null)
  const live = new Set(songs.map((song) => song.id))
  const takes = (await tx.objectStore('takes').getAll()).filter((take) => live.has(take.songId))
  const takeIds = new Set(takes.map((take) => take.id))
  const routines = (await tx.objectStore('routines').getAll()).filter((routine) => routine.deletedAt === null)
  const recordings = (await tx.objectStore('recordings').getAll()).filter((info) => takeIds.has(info.takeId))
  const audio = (await tx.objectStore('songAudio').getAll()).filter((info) => live.has(info.songId))
  const withAudio = new Set(audio.map((info) => info.songId))
  const backing = (await tx.objectStore('songBacking').getAll()).filter((info) => withAudio.has(info.songId))
  await tx.done
  return {
    songAudio: audio.length,
    songAudioBytes: [...audio, ...backing].reduce((sum, info) => sum + info.bytes, 0),
    songs: songs.length,
    takes: takes.length,
    routines: routines.length,
    recordings: recordings.length,
    tabBytes: songs.reduce((sum, song) => sum + song.size, 0),
    recordingBytes: recordings.reduce((sum, info) => sum + info.bytes, 0),
  }
}

/** A name that is safe as a file name on every system, kept short. */
function safeName(name: string, fallback: string): string {
  const clean = name
    // oxlint-disable-next-line no-control-regex -- control characters are among those replaced
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 100)
    .trim()
  return clean || fallback
}

/** `name`, or `name (2)`, `name (3)`… before the extension, whichever is not taken yet. */
function uniqueName(folder: string, name: string, taken: Set<string>): string {
  const dot = name.lastIndexOf('.')
  const [base, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  let path = `${folder}/${name}`
  for (let n = 2; taken.has(path.toLowerCase()); n++) path = `${folder}/${base} (${n})${extension}`
  taken.add(path.toLowerCase())
  return path
}

const pad = (n: number) => String(n).padStart(2, '0')

/** The name a backup is downloaded under, with the day it was made. */
export function backupFileName(at: number): string {
  const date = new Date(at)
  return `riffmaster-backup-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.zip`
}

/** Makes a backup of the library, with or without the recordings of takes and of songs. */
export async function makeBackup(options: { recordings: boolean; songAudio: boolean }, now = Date.now()): Promise<{ blob: Blob; name: string }> {
  const database = await db()
  const tx = database.transaction(['songs', 'files', 'takes', 'routines', 'recordings', 'songAudio', 'songBacking'])
  const allSongs = await tx.objectStore('songs').getAll()
  const songs = allSongs
    .filter((song) => song.deletedAt === null)
    .sort((a, b) => a.addedAt - b.addedAt || a.id.localeCompare(b.id))
  const entries: ZipEntry[] = []
  const taken = new Set<string>([MANIFEST])
  const backupSongs: BackupSong[] = []
  for (const song of songs) {
    const data = await tx.objectStore('files').get(song.id)
    // A song whose file is gone cannot be opened here either.
    if (!data) continue
    const name = safeName(song.fileName, 'tab')
    const file = uniqueName('tabs', name, taken)
    entries.push({ name: file, data })
    const backupSong: BackupSong = { ...song, file }
    delete backupSong.mergedInto
    const original = await tx.objectStore('files').get(originalKey(song.id))
    if (original) {
      backupSong.original = uniqueName('originals', name, taken)
      entries.push({ name: backupSong.original, data: original })
    }
    backupSongs.push(backupSong)
  }
  const live = new Set(backupSongs.map((song) => song.id))
  const takes = (await tx.objectStore('takes').getAll()).filter((take) => live.has(take.songId)).sort((a, b) => a.at - b.at)
  const takeIds = new Set(takes.map((take) => take.id))
  // A backup leaves out songs merged into others, so their routines are put on the songs kept.
  const merged = mergedSongs(allSongs)
  const routines = (await tx.objectStore('routines').getAll())
    .filter((routine) => routine.deletedAt === null)
    .map((routine) => followMerges(routine, merged))
  const infos = options.recordings ? (await tx.objectStore('recordings').getAll()).filter((info) => takeIds.has(info.takeId)) : []
  const audioInfos: SongAudioInfo[] = options.songAudio ? (await tx.objectStore('songAudio').getAll()).filter((info) => live.has(info.songId)) : []
  const backingInfos = new Map(options.songAudio ? (await tx.objectStore('songBacking').getAll()).map((info) => [info.songId, info]) : [])
  await tx.done

  // The sound is read one recording at a time, outside the first transaction.
  const recordings: BackupRecording[] = []
  for (const { bytes: _bytes, ...info } of infos) {
    const wav = await database.get('recordingAudio', info.takeId)
    if (!wav) continue
    const file = uniqueName('recordings', `${safeName(info.takeId, 'take')}.wav`, taken)
    entries.push({ name: file, data: wav })
    recordings.push({ ...info, file })
  }

  const songAudio: BackupSongAudio[] = []
  for (const info of audioInfos) {
    const data = await database.get('songAudioData', info.songId)
    if (!data) continue
    const file = uniqueName('songs', safeName(info.name, 'recording'), taken)
    entries.push({ name: file, data })
    const kept: BackupSongAudio = { songId: info.songId, name: info.name, type: info.type, file }
    const backing = backingInfos.get(info.songId)
    const backingData = backing && backing.bandHash === info.hash ? await database.get('songBackingData', info.songId) : undefined
    if (backing && backingData) {
      const backingFile = uniqueName('songs', safeName(backing.name, 'without guitar'), taken)
      entries.push({ name: backingFile, data: backingData })
      kept.backing = { name: backing.name, type: backing.type, file: backingFile, offsetMs: backing.offsetMs ?? 0 }
    }
    songAudio.push(kept)
  }

  const manifest: Manifest = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: now,
    app: BUILD_VERSION,
    songs: backupSongs,
    takes,
    routines,
    recordings,
    songAudio,
    findNoteBest: loadFindNote().best,
    chordSwaps: loadChordSwap().results,
  }
  const json = new TextEncoder().encode(JSON.stringify(manifest, null, 1))
  // The description first, so it is found at once by anyone looking inside.
  const blob = writeZip([{ name: MANIFEST, data: json }, ...entries], new Date(now))
  return { blob, name: backupFileName(now) }
}

/** A file that is not a backup this version can read; the message says why, for the person restoring. */
export class BackupError extends Error {}

/** A backup that has been read and checked, ready to restore. */
export interface BackupContents {
  createdAt: number
  summary: BackupSummary
  /** Internal: what the backup holds and where. */
  manifest: Manifest
  files: Map<string, ZipFile>
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const whole = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null)
const time = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null)
const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const id = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 && value.length <= 64 ? value : null)
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '')
const wholes = (value: unknown): number[] => (Array.isArray(value) ? value.filter((item): item is number => whole(item) !== null) : [])

function cleanSettings(value: unknown): SongSettings {
  const settings = isObject(value) ? value : {}
  const out: SongSettings = {
    speed: finite(settings.speed) !== null && (settings.speed as number) > 0 ? clampSpeed(settings.speed as number) : 1,
    trackIndex: whole(settings.trackIndex),
    mutedTracks: wholes(settings.mutedTracks),
    soloTracks: wholes(settings.soloTracks),
    volumes: {},
  }
  if (isObject(settings.volumes)) {
    for (const [track, volume] of Object.entries(settings.volumes)) {
      if (/^\d+$/.test(track) && finite(volume) !== null && (volume as number) >= 0) out.volumes![Number(track)] = volume as number
    }
  }
  // The player checks both against the song when it opens it.
  if (Number.isInteger(settings.pitch) && settings.pitch !== 0) out.pitch = settings.pitch as number
  if (isObject(settings.setups)) out.setups = settings.setups as SongSettings['setups']
  const sounds = cleanSounds(settings.sounds)
  if (sounds) out.sounds = sounds
  const recording = cleanRecordingSettings(settings.recording)
  if (recording) out.recording = recording
  const mixes = cleanMixes(settings.mixes, MAX_VOLUME, MAX_RECORDING_VOLUME)
  if (mixes.length > 0) out.mixes = mixes
  return out
}

function cleanSong(value: unknown, files: Map<string, ZipFile>, now: number): BackupSong | null {
  if (!isObject(value) || value.deletedAt != null) return null
  const songId = id(value.id)
  const file = typeof value.file === 'string' && files.has(value.file) ? value.file : null
  if (!songId || !file) return null
  const song: BackupSong = {
    id: songId,
    title: text(value.title, 300) || 'Untitled',
    artist: text(value.artist, 300),
    fileName: text(value.fileName, 300) || 'tab.gp',
    size: files.get(file)!.size,
    hash: '',
    addedAt: time(value.addedAt) ?? now,
    updatedAt: time(value.updatedAt) ?? now,
    lastOpenedAt: time(value.lastOpenedAt) ?? time(value.addedAt) ?? now,
    deletedAt: null,
    settings: cleanSettings(value.settings),
    file,
  }
  const lists = listsOf({ lists: value.lists } as Song)
  if (Object.keys(lists).length > 0) song.lists = { ...lists }
  if (typeof value.original === 'string' && files.has(value.original)) song.original = value.original
  return song
}

function cleanTally(value: unknown): BarTally | null {
  if (!isObject(value)) return null
  const scored = whole(value.scored)
  const missed = whole(value.missed)
  const offTime = whole(value.offTime)
  return scored === null || missed === null || offTime === null ? null : { scored, missed, offTime }
}

function cleanGroup(value: unknown): TimingGroup | undefined {
  if (!isObject(value)) return undefined
  const n = whole(value.n)
  const ms = finite(value.ms)
  return n === null || ms === null ? undefined : { n, ms, spots: wholes(value.spots) }
}

function cleanTiming(value: unknown): TimingTally | undefined {
  if (!isObject(value)) return undefined
  const sitting = finite(value.sitting)
  if (sitting === null) return undefined
  const timing: TimingTally = { sitting }
  for (const key of ['stringChange', 'shift', 'fast'] as const) {
    const group = cleanGroup(value[key])
    if (group) timing[key] = group
  }
  if (isObject(value.bias) && whole(value.bias.n) !== null && finite(value.bias.ms) !== null) {
    timing.bias = { n: value.bias.n as number, ms: value.bias.ms as number }
  }
  return timing
}

function cleanTake(value: unknown): TakeRecord | null {
  if (!isObject(value)) return null
  const takeId = id(value.id)
  const songId = id(value.songId)
  const numbers = {
    at: time(value.at),
    trackIndex: whole(value.trackIndex),
    startBar: whole(value.startBar),
    endBar: whole(value.endBar),
    scored: whole(value.scored),
    onTime: whole(value.onTime),
    early: whole(value.early),
    late: whole(value.late),
    missed: whole(value.missed),
  }
  const speed = finite(value.speed)
  const accuracy = finite(value.accuracy)
  if (!takeId || !songId || Object.values(numbers).some((n) => n === null) || !speed || speed <= 0) return null
  if (accuracy === null || accuracy < 0 || accuracy > 1) return null
  const bars: Record<number, BarTally> = {}
  if (isObject(value.bars)) {
    for (const [bar, tally] of Object.entries(value.bars)) {
      const clean = cleanTally(tally)
      if (/^\d+$/.test(bar) && clean) bars[Number(bar)] = clean
    }
  }
  const take: TakeRecord = {
    id: takeId,
    songId,
    ...(numbers as { [K in keyof typeof numbers]: number }),
    speed,
    accuracy,
    bars,
    trainer: value.trainer === true,
  }
  if (value.rhythm === true) take.rhythm = true
  const timing = cleanTiming(value.timing)
  if (timing) take.timing = timing
  const duration = time(value.durationMs)
  if (duration !== null) take.durationMs = duration
  return take
}

function cleanRecording(value: unknown, files: Map<string, ZipFile>): BackupRecording | null {
  if (!isObject(value)) return null
  const takeId = id(value.takeId)
  const songId = id(value.songId)
  const file = typeof value.file === 'string' && files.has(value.file) ? value.file : null
  const at = time(value.at)
  const songStartMs = finite(value.songStartMs)
  const startTick = whole(value.startTick)
  const endTick = whole(value.endTick)
  const speed = finite(value.speed)
  const trackIndex = whole(value.trackIndex)
  if (!takeId || !songId || !file || at === null || songStartMs === null || startTick === null || endTick === null) return null
  if (!speed || speed <= 0 || trackIndex === null) return null
  const recording: BackupRecording = { takeId, songId, file, at, songStartMs, startTick, endTick, speed, trackIndex }
  if (Number.isInteger(value.pitch)) recording.pitch = value.pitch as number
  return recording
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/** Reads a backup file and checks what is in it. Throws BackupError if it cannot be restored. */
export async function readBackup(file: Blob, now = Date.now()): Promise<BackupContents> {
  let entries: ZipFile[]
  try {
    entries = await readZip(file)
  } catch (error) {
    if (error instanceof ZipError) throw new BackupError('This file is not a RiffMaster backup.')
    throw error
  }
  const files = new Map(entries.map((entry) => [entry.name, entry]))
  const description = files.get(MANIFEST)
  if (!description) throw new BackupError('This file is not a RiffMaster backup.')
  let raw: unknown
  try {
    raw = JSON.parse(new TextDecoder().decode(await description.read()))
  } catch {
    throw new BackupError('This backup is damaged and cannot be restored.')
  }
  if (!isObject(raw) || raw.format !== BACKUP_FORMAT) throw new BackupError('This file is not a RiffMaster backup.')
  if (typeof raw.version !== 'number' || raw.version > BACKUP_VERSION) {
    throw new BackupError('This backup was made by a newer version of RiffMaster. Update the app, then restore it.')
  }
  const songs = list(raw.songs).flatMap((item) => cleanSong(item, files, now) ?? [])
  const takes = list(raw.takes).flatMap((item) => cleanTake(item) ?? [])
  const routines = list(raw.routines).flatMap((item) => {
    const routine = cleanRoutine(item)
    return routine && routine.deletedAt === null ? [routine] : []
  })
  const recordings = list(raw.recordings).flatMap((item) => cleanRecording(item, files) ?? [])
  const songAudio = list(raw.songAudio).flatMap((item): BackupSongAudio[] => {
    if (!isObject(item)) return []
    const songId = id(item.songId)
    const file = typeof item.file === 'string' && files.has(item.file) ? item.file : null
    if (!songId || !file) return []
    const kept: BackupSongAudio = { songId, file, name: text(item.name, 300) || 'recording', type: text(item.type, 100) }
    const backing = isObject(item.backing) ? item.backing : null
    if (backing && typeof backing.file === 'string' && files.has(backing.file) && backing.file !== file) {
      const offsetMs = typeof backing.offsetMs === 'number' && Number.isFinite(backing.offsetMs) ? Math.max(-MAX_OFFSET_MS, Math.min(MAX_OFFSET_MS, Math.round(backing.offsetMs))) : 0
      kept.backing = { file: backing.file, name: text(backing.name, 300) || 'without guitar', type: text(backing.type, 100), offsetMs }
    }
    return [kept]
  })
  const findNoteBest: Record<string, number> = {}
  if (isObject(raw.findNoteBest)) {
    for (const [key, value] of Object.entries(raw.findNoteBest)) if (time(value) !== null) findNoteBest[key] = value as number
  }
  const createdAt = time(raw.createdAt) ?? 0
  const manifest: Manifest = { format: BACKUP_FORMAT, version: raw.version, createdAt, app: text(raw.app, 64), songs, takes, routines, recordings, songAudio, findNoteBest, chordSwaps: cleanResults(raw.chordSwaps) }
  return {
    createdAt,
    manifest,
    files,
    summary: {
      songs: songs.length,
      takes: takes.length,
      routines: routines.length,
      recordings: recordings.length,
      tabBytes: songs.reduce((sum, song) => sum + song.size, 0),
      recordingBytes: recordings.reduce((sum, recording) => sum + files.get(recording.file)!.size, 0),
      songAudio: songAudio.length,
      songAudioBytes: songAudio.reduce((sum, audio) => sum + files.get(audio.file)!.size + (audio.backing ? files.get(audio.backing.file)!.size : 0), 0),
    },
  }
}

export interface RestoreReport {
  /** Songs added, or brought back from having been removed. */
  songsAdded: number
  /** Songs that were already here, kept as they are. */
  songsHere: number
  takesAdded: number
  routinesAdded: number
  recordingsAdded: number
  /** Recordings left out, for want of room or because their take is not here. */
  recordingsLeftOut: number
  /** Songs' own recordings added. */
  songAudioAdded: number
  /** Titles of songs whose file in the backup could not be read. */
  damaged: string[]
}

/** The id a take gets when its song is already here under another id; the same as sync gives it. */
const movedTakeId = (takeId: string) => `${takeId}.m`

/**
 * Adds what a backup holds and this device does not. Everything added is
 * sent by sync like any change made here, and wins over a removal made
 * elsewhere since the backup, except for removed takes, which stay removed
 * on the other devices.
 */
export async function restoreBackup(contents: BackupContents, now = Date.now()): Promise<RestoreReport> {
  const { manifest, files } = contents
  const report: RestoreReport = { songsAdded: 0, songsHere: 0, takesAdded: 0, routinesAdded: 0, recordingsAdded: 0, recordingsLeftOut: 0, songAudioAdded: 0, damaged: [] }

  // Files are read and checked before the transaction, which cannot wait for anything else.
  const prepared: { song: BackupSong; data: ArrayBuffer; original: ArrayBuffer | null }[] = []
  for (const song of manifest.songs) {
    try {
      const data = await files.get(song.file)!.read()
      let original: ArrayBuffer | null = null
      if (song.original) original = await files.get(song.original)!.read().catch(() => null)
      prepared.push({ song: { ...song, hash: await sha256(data), size: data.byteLength }, data, original })
    } catch (error) {
      if (!(error instanceof ZipError)) throw error
      report.damaged.push(song.title)
    }
  }

  const database = await db()
  const tx = database.transaction(['songs', 'files', 'takes', 'routines', 'outbox'], 'readwrite')
  const songs = tx.objectStore('songs')
  const outbox = tx.objectStore('outbox')
  /** Each backup song's id here. */
  const songIds = new Map<string, string>()
  for (const { song, data, original } of prepared) {
    const { file: _file, original: _original, ...record } = song
    const local = await songs.get(song.id)
    const here = local && local.deletedAt === null ? local : (await songs.index('hash').getAll(song.hash)).find((item) => item.deletedAt === null)
    if (here) {
      songIds.set(song.id, here.id)
      report.songsHere++
      const lists = mergeLists(here, record)
      if (!sameLists(lists, here.lists)) {
        const next: Song = { ...here, updatedAt: Math.max(now, here.updatedAt + 1) }
        if (lists) next.lists = lists
        await songs.put(next)
        await markSong(outbox, here.id)
      }
      continue
    }
    // Newer than any removal made elsewhere since the backup, so the song comes back everywhere.
    await songs.put({ ...record, updatedAt: Math.max(now, (local?.updatedAt ?? 0) + 1) })
    await tx.objectStore('files').put(data, song.id)
    if (original) await tx.objectStore('files').put(original, originalKey(song.id))
    else await tx.objectStore('files').delete(originalKey(song.id))
    await markSong(outbox, song.id)
    songIds.set(song.id, song.id)
    report.songsAdded++
  }

  /** Each backup take's id here, for those here now. */
  const takeIds = new Map<string, string>()
  const takes = tx.objectStore('takes')
  for (const take of manifest.takes) {
    const songId = songIds.get(take.songId)
    if (!songId) continue
    const already = await takes.get(take.id)
    if (already && already.songId === songId) {
      takeIds.set(take.id, take.id)
      continue
    }
    const takeId = songId === take.songId ? take.id : movedTakeId(take.id)
    takeIds.set(take.id, takeId)
    if (await takes.get(takeId)) continue
    const record = { ...take, id: takeId, songId }
    await takes.put(record)
    await markTake(outbox, record)
    report.takesAdded++
  }

  const routines = tx.objectStore('routines')
  for (const routine of manifest.routines) {
    const local = await routines.get(routine.id)
    if (local && local.deletedAt === null) continue
    const steps = routine.steps.map((step) => (step.songId ? { ...step, songId: songIds.get(step.songId) ?? step.songId } : step))
    await routines.put({ ...routine, steps, updatedAt: Math.max(now, (local?.updatedAt ?? 0) + 1) })
    await markRoutine(outbox, routine.id)
    report.routinesAdded++
  }
  await tx.done

  // A song's own recording comes back where the song has none; its sound is read one at a time.
  for (const audio of manifest.songAudio) {
    const songId = songIds.get(audio.songId)
    if (!songId || (await database.getKey('songAudio', songId)) !== undefined) continue
    try {
      const band = await saveSongAudio(songId, { name: audio.name, type: audio.type, data: await files.get(audio.file)!.read() })
      report.songAudioAdded++
      const backing = audio.backing
      if (backing) {
        const data = await files.get(backing.file)!.read()
        await saveSongAudio(songId, { name: backing.name, type: backing.type, data }, now, 'backing', { offsetMs: backing.offsetMs, bandHash: band.hash })
      }
    } catch (error) {
      if (!(error instanceof ZipError)) throw error
    }
  }
  report.recordingsAdded = await restoreRecordings(manifest.recordings, files, songIds, takeIds)
  report.recordingsLeftOut = manifest.recordings.length - report.recordingsAdded

  if (Object.keys(manifest.findNoteBest).length > 0) {
    const store = loadFindNote()
    saveFindNote({ ...store, best: mergeBest(store.best, manifest.findNoteBest) })
  }
  if (manifest.chordSwaps.length > 0) {
    const store = loadChordSwap()
    saveChordSwap({ ...store, results: mergeResults(store.results, manifest.chordSwaps) })
  }
  if (report.songsAdded + report.songsHere + report.takesAdded + report.routinesAdded > 0) noteLocalChange()
  return report
}

/**
 * Adds the recordings of takes that are here and have none, as many as the
 * room for recordings allows, newest first, as if they had been kept here.
 * Returns how many were added.
 */
async function restoreRecordings(
  recordings: BackupRecording[],
  files: Map<string, ZipFile>,
  songIds: Map<string, string>,
  takeIds: Map<string, string>,
): Promise<number> {
  const existing = await (await db()).getAll('recordings')
  const recorded = new Set(existing.map((info) => info.takeId))
  const candidates = recordings.flatMap((recording) => {
    const takeId = takeIds.get(recording.takeId)
    const songId = songIds.get(recording.songId)
    return takeId && songId && !recorded.has(takeId) ? [{ ...recording, takeId, songId, bytes: files.get(recording.file)!.size }] : []
  })
  if (candidates.length === 0) return 0
  // Which recordings would be kept if all had been made here, as saving keeps them.
  const all = [...existing.map((info) => ({ at: info.at, bytes: info.bytes, candidate: null })), ...candidates.map((candidate) => ({ at: candidate.at, bytes: candidate.bytes, candidate }))]
  all.sort((a, b) => b.at - a.at)
  const chosen: typeof candidates = []
  let count = 0
  let bytes = 0
  for (const item of all) {
    if (count >= MAX_RECORDINGS) break
    if (bytes + item.bytes > MAX_RECORDING_BYTES) continue
    count++
    bytes += item.bytes
    if (item.candidate) chosen.push(item.candidate)
  }
  // Oldest first, so that making room lets go of the recordings not chosen.
  chosen.sort((a, b) => a.at - b.at)
  let added = 0
  for (const { file, bytes: _bytes, ...info } of chosen) {
    let wav: ArrayBuffer
    try {
      wav = await files.get(file)!.read()
    } catch (error) {
      if (error instanceof ZipError) continue
      throw error
    }
    await saveRecording({ ...info, wav })
    added++
  }
  return added
}
