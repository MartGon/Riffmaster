import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as alphaTab from '@coderline/alphatab'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Routine, Song, TakeRecord } from '../src/library/types.ts'
import type { SongSizes } from '../src/plan/plan.ts'
import { markPickup } from '../src/player/pickup.ts'
import { notedBarCounts } from '../src/player/songSize.ts'
import { cleanRoutine, followMerges, mergedSongs } from '../src/routines/routine.ts'
import { missingTable } from '../src/sync/supabaseRemote.ts'
import { signedInUser } from './connect.ts'

/** The library as every device will have it once they have synced: songs not deleted, and their takes. */
export interface Library {
  songs: Song[]
  /** Oldest first, each under the song it belongs to now. */
  takes: TakeRecord[]
  /** Routines not deleted, most recently changed first. */
  routines: Routine[]
  /** Every routine record, deleted ones too, by id: a change must be newer than what is there. */
  routineVersions: Map<string, number>
  /** False when the Supabase project has no routines table yet. */
  routinesAvailable: boolean
}

export interface TakeRow {
  id: string
  songId: string
  record: TakeRecord | null
}

/**
 * Builds the library from the rows sync left in Supabase, the way the app
 * takes them in: a song merged into another passes its takes on, takes of a
 * deleted song go with it, and a removed take is an empty row.
 */
export function libraryFromRows(songRows: Song[], takeRows: TakeRow[], routineRows: { id: string; updatedAt: number; record: unknown }[] | null = []): Library {
  const byId = new Map(songRows.map((song) => [song.id, song]))
  const current = (id: string): Song | null => {
    let song = byId.get(id)
    for (let hops = 0; song && song.deletedAt !== null && song.mergedInto && hops < 20; hops++) {
      song = byId.get(song.mergedInto)
    }
    return song && song.deletedAt === null ? song : null
  }
  const ids = new Set(takeRows.filter((row) => row.record).map((row) => row.id))
  const takes: TakeRecord[] = []
  for (const row of takeRows) {
    if (!row.record) continue
    // A take already moved to the song its own was merged into.
    if (ids.has(`${row.id}.m`)) continue
    const song = current(row.songId)
    if (song) takes.push({ ...row.record, id: row.id, songId: song.id })
  }
  takes.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
  const routines: Routine[] = []
  const routineVersions = new Map<string, number>()
  const merged = mergedSongs(songRows)
  for (const row of routineRows ?? []) {
    routineVersions.set(row.id, row.updatedAt)
    const routine = cleanRoutine({ ...(typeof row.record === 'object' && row.record ? row.record : {}), id: row.id, updatedAt: row.updatedAt })
    if (routine && routine.deletedAt === null) routines.push(followMerges(routine, merged))
  }
  routines.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
  return { songs: songRows.filter((song) => song.deletedAt === null), takes, routines, routineVersions, routinesAvailable: routineRows !== null }
}

export class NoRoutinesTable extends Error {
  constructor() {
    super('The Supabase project has no routines table yet. Run supabase/schema.sql again in the SQL Editor (it is safe to run twice), then try again.')
  }
}

const PAGE = 1000
const FRESH_MS = 20_000

function cacheDir(): string {
  const base = process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache')
  return path.join(base, 'riffmaster', 'tabs')
}

function loadScore(data: Uint8Array): alphaTab.model.Score {
  const settings = new alphaTab.Settings()
  settings.core.logLevel = alphaTab.LogLevel.None
  return markPickup(alphaTab.importer.ScoreLoader.loadScoreFromBytes(data, settings), settings)
}

/** Reads the signed-in user's synced library, a little at a time and kept for a few seconds. */
export class LibrarySource {
  private library: { at: number; value: Promise<Library> } | null = null
  private scores = new Map<string, Promise<alphaTab.model.Score>>()
  private client: SupabaseClient

  constructor(client: SupabaseClient) {
    this.client = client
  }

  get(): Promise<Library> {
    if (!this.library || Date.now() - this.library.at > FRESH_MS) {
      const value = this.fetch()
      this.library = { at: Date.now(), value }
      value.catch(() => {
        if (this.library?.value === value) this.library = null
      })
    }
    return this.library.value
  }

  private async fetch(): Promise<Library> {
    const userId = await signedInUser(this.client)
    const songs: Song[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.client
        .from('songs')
        .select('id, record')
        .eq('user_id', userId)
        .order('id')
        .range(from, from + PAGE - 1)
      if (error) throw new Error(error.message)
      for (const row of data ?? []) songs.push({ ...(row.record as Song), id: row.id })
      if ((data ?? []).length < PAGE) break
    }
    const takes: TakeRow[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.client
        .from('takes')
        .select('id, song_id, record')
        .eq('user_id', userId)
        .order('id')
        .range(from, from + PAGE - 1)
      if (error) throw new Error(error.message)
      for (const row of data ?? []) takes.push({ id: row.id, songId: row.song_id, record: row.record as TakeRecord | null })
      if ((data ?? []).length < PAGE) break
    }
    let routines: { id: string; updatedAt: number; record: unknown }[] | null = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.client
        .from('routines')
        .select('id, updated_at, record')
        .eq('user_id', userId)
        .order('id')
        .range(from, from + PAGE - 1)
      if (error && missingTable(error)) {
        routines = null
        break
      }
      if (error) throw new Error(error.message)
      for (const row of data ?? []) routines.push({ id: row.id, updatedAt: Number(row.updated_at), record: row.record })
      if ((data ?? []).length < PAGE) break
    }
    return libraryFromRows(songs, takes, routines)
  }

  /** Stores routines, new, changed or deleted; the newer version of each wins. */
  async pushRoutines(routines: Routine[]): Promise<void> {
    await signedInUser(this.client)
    const rows = routines.map((routine) => ({ id: routine.id, updatedAt: routine.updatedAt, record: routine }))
    const { error } = await this.client.rpc('push_routines', { rows })
    this.library = null
    if (error) {
      if (missingTable(error) || error.code === 'PGRST202' || /push_routines/.test(error.message)) throw new NoRoutinesTable()
      throw new Error(error.message)
    }
  }

  /** The song's tab, read from the synced file, kept on disk by its contents. */
  score(song: Song): Promise<alphaTab.model.Score> {
    let score = this.scores.get(song.hash)
    if (!score) {
      score = this.download(song.hash).then(loadScore)
      this.scores.set(song.hash, score)
      score.catch(() => this.scores.delete(song.hash))
    }
    return score
  }

  private async download(hash: string): Promise<Uint8Array> {
    if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error('The song has no file reference.')
    const cached = path.join(cacheDir(), hash)
    try {
      return new Uint8Array(fs.readFileSync(cached))
    } catch {
      // Not fetched before.
    }
    const userId = await signedInUser(this.client)
    const { data, error } = await this.client.storage.from('tabs').download(`${userId}/${hash}`)
    if (error || !data) throw new Error(`The tab file has not been synced yet (${error?.message ?? 'missing'}).`)
    const bytes = new Uint8Array(await data.arrayBuffer())
    fs.mkdirSync(cacheDir(), { recursive: true, mode: 0o700 })
    fs.writeFileSync(cached, bytes, { mode: 0o600 })
    return bytes
  }

  /** Each song's size, for the songs given, as the app notes it when a song is opened. Songs whose file cannot be read are left out. */
  async sizes(songs: Song[]): Promise<SongSizes> {
    const sizes: SongSizes = {}
    await Promise.all(
      songs.map(async (song) => {
        try {
          const score = await this.score(song)
          sizes[song.id] = { bars: score.masterBars.length, tracks: score.tracks.length, noted: notedBarCounts(score) }
        } catch {
          // Progress then counts only the bars played.
        }
      }),
    )
    return sizes
  }
}
