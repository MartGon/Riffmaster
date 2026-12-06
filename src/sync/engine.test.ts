import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Ids given next to new songs and takes, so a test can choose which copy of a song is kept; random otherwise. */
const nextIds: string[] = []
vi.mock('../lib/ids', async (original) => {
  const ids = await original<typeof import('../lib/ids')>()
  return { ...ids, randomId: () => nextIds.shift() ?? ids.randomId() }
})
import {
  saveSongLists,
  addSong,
  addTake,
  clearTakes,
  deleteRoutine,
  getRecording,
  listRoutines,
  saveRoutine,
  deleteSong,
  listSongs,
  listTakes,
  openSong,
  resetConnection,
  saveEditedSong,
  saveRecording,
  saveSongSettings,
} from '../library/db'
import type { Routine, Song, TakeRecord } from '../library/types'
import { type Cursor, type Remote, syncOnce } from './engine'

function file(text: string): ArrayBuffer {
  return new TextEncoder().encode(text).buffer as ArrayBuffer
}

const text = (data: ArrayBuffer) => new TextDecoder().decode(data)

const song = (title: string, contents = title) => ({
  title,
  artist: 'Someone',
  fileName: `${title}.gp`,
  data: file(contents),
})

const take = (songId: string, trackIndex = 0): Omit<TakeRecord, 'id'> => ({
  songId,
  at: Date.now(),
  trackIndex,
  speed: 1,
  startBar: 0,
  endBar: 3,
  scored: 10,
  onTime: 8,
  early: 1,
  late: 0,
  missed: 1,
  accuracy: 0.9,
  bars: {},
  trainer: false,
})

/** The server, following the rules in supabase/schema.sql. */
class FakeServer {
  songs = new Map<string, { id: string; updatedAt: number; record: Song; modified: string }>()
  takes = new Map<string, { id: string; songId: string; record: TakeRecord | null; modified: string }>()
  routines = new Map<string, { id: string; updatedAt: number; record: unknown; modified: string }>()
  /** False for a project set up before routines existed. */
  routinesTable = true
  files = new Map<string, ArrayBuffer>()
  uploads = 0
  private clock = Date.parse('2026-01-01T00:00:00Z')
  offline = false

  private now() {
    this.clock += 1
    return new Date(this.clock).toISOString()
  }

  private check() {
    if (this.offline) throw new TypeError('Failed to fetch')
  }

  remote(userId = 'user-1'): Remote {
    const page = <T extends { id: string; modified: string }>(rows: T[], after: Cursor | null, limit: number) =>
      rows
        .filter((row) => !after || row.modified > after.modified || (row.modified === after.modified && row.id > after.id))
        .sort((a, b) => (a.modified === b.modified ? (a.id < b.id ? -1 : 1) : a.modified < b.modified ? -1 : 1))
        .slice(0, limit)
        .map((row) => structuredClone(row))
    return {
      userId,
      pullSongs: async (after, limit) => {
        this.check()
        return page([...this.songs.values()], after, limit)
      },
      pullTakes: async (after, limit) => {
        this.check()
        return page([...this.takes.values()], after, limit)
      },
      pushSongs: async (rows) => {
        this.check()
        for (const row of rows) {
          const known = this.songs.get(row.id)
          if (known && known.updatedAt >= row.updatedAt) continue
          this.songs.set(row.id, { ...structuredClone(row), modified: this.now() })
        }
      },
      pushTakes: async (rows) => {
        this.check()
        for (const row of rows) {
          const known = this.takes.get(row.id)
          if (known && (known.record === null || row.record !== null)) continue
          this.takes.set(row.id, { ...structuredClone(row), modified: this.now() })
        }
      },
      pullRoutines: async (after, limit) => {
        this.check()
        return this.routinesTable ? page([...this.routines.values()], after, limit) : null
      },
      pushRoutines: async (rows) => {
        this.check()
        if (!this.routinesTable) throw new Error('Could not find the function public.push_routines')
        for (const row of rows) {
          const known = this.routines.get(row.id)
          if (known && known.updatedAt >= row.updatedAt) continue
          this.routines.set(row.id, { ...structuredClone(row), modified: this.now() })
        }
      },
      upload: async (hash, data) => {
        this.check()
        this.uploads++
        if (!this.files.has(hash)) this.files.set(hash, data.slice(0))
      },
      download: async (hash) => {
        this.check()
        const data = this.files.get(hash)
        if (!data) throw new Error(`No file ${hash}`)
        return data.slice(0)
      },
    }
  }
}

const record = (takeId: string, songId: string) =>
  saveRecording({ takeId, songId, at: 1, wav: new ArrayBuffer(8), songStartMs: 0, startTick: 0, endTick: 960, speed: 1, trackIndex: 0 })

/** Two browsers, each with its own library. */

const devices = { a: new IDBFactory(), b: new IDBFactory() }
async function on(device: keyof typeof devices) {
  await resetConnection()
  globalThis.indexedDB = devices[device]
}

let server: FakeServer

beforeEach(async () => {
  devices.a = new IDBFactory()
  devices.b = new IDBFactory()
  server = new FakeServer()
  await on('a')
})

describe('sync', () => {
  it('copies songs, their files and takes to another device', async () => {
    const added = await addSong(song('Song A', 'tab A'))
    await addTake(take(added.id))
    const first = await syncOnce(server.remote())
    expect(first.sent).toBe(2)

    await on('b')
    const result = await syncOnce(server.remote())
    expect(result.changed).toBe(true)
    const list = await listSongs()
    expect(list.map((s) => s.title)).toEqual(['Song A'])
    const opened = await openSong(list[0].id)
    expect(text(opened!.data)).toBe('tab A')
    expect(await listTakes(added.id)).toHaveLength(1)
  })

  it('sends nothing again once everything is sent', async () => {
    await addSong(song('Song A'))
    await syncOnce(server.remote())
    const again = await syncOnce(server.remote())
    expect(again).toEqual({ changed: false, sent: 0, received: 0 })
    expect(server.uploads).toBe(1)
  })

  it('keeps the newer settings of a song changed on both devices', async () => {
    const added = await addSong(song('Song A'), 1000)
    await syncOnce(server.remote())
    await on('b')
    await syncOnce(server.remote())

    await saveSongSettings(added.id, { ...added.settings, speed: 0.5 }, 3000)
    await syncOnce(server.remote())
    await on('a')
    await saveSongSettings(added.id, { ...added.settings, speed: 0.75 }, 2000)
    await syncOnce(server.remote())
    expect((await listSongs())[0].settings.speed).toBe(0.5)
    await on('b')
    await syncOnce(server.remote())
    expect((await listSongs())[0].settings.speed).toBe(0.5)
  })

  it('removes a deleted song and its takes on the other device', async () => {
    const added = await addSong(song('Song A'))
    await addTake(take(added.id))
    await syncOnce(server.remote())
    await on('b')
    await syncOnce(server.remote())

    await on('a')
    await deleteSong(added.id)
    await syncOnce(server.remote())
    await on('b')
    await syncOnce(server.remote())
    expect(await listSongs()).toEqual([])
    expect(await listTakes(added.id)).toEqual([])
    expect(await openSong(added.id)).toBeNull()
  })

  it('sends an edited file and its new contents arrive', async () => {
    const added = await addSong(song('Song A', 'first'))
    await syncOnce(server.remote())
    await on('b')
    await syncOnce(server.remote())

    await saveEditedSong(added.id, file('second'), { title: 'Song A (edit)', artist: 'Someone' })
    await syncOnce(server.remote())
    await on('a')
    await syncOnce(server.remote())
    const opened = await openSong(added.id)
    expect(opened!.song.title).toBe('Song A (edit)')
    expect(text(opened!.data)).toBe('second')
  })

  it('keeps removed takes removed', async () => {
    const added = await addSong(song('Song A'))
    await addTake(take(added.id, 0))
    await addTake(take(added.id, 1))
    await syncOnce(server.remote())
    await on('b')
    await syncOnce(server.remote())
    await clearTakes(added.id, 0)
    await syncOnce(server.remote())

    await on('a')
    await syncOnce(server.remote())
    expect((await listTakes(added.id)).map((t) => t.trackIndex)).toEqual([1])
    // A device that has never synced does not bring the removed take back either.
    devices.b = new IDBFactory()
    await on('b')
    await syncOnce(server.remote())
    expect((await listTakes(added.id)).map((t) => t.trackIndex)).toEqual([1])
  })

  it('lets the recordings of a song deleted on another device go', async () => {
    const added = await addSong(song('Song A'))
    const kept = await addTake(take(added.id))
    await syncOnce(server.remote())
    await on('b')
    await syncOnce(server.remote())
    await record(kept.id, added.id)

    await on('a')
    await deleteSong(added.id)
    await syncOnce(server.remote())
    await on('b')
    await syncOnce(server.remote())
    expect(await getRecording(kept.id)).toBeUndefined()
  })

  // Either device may hold the copy that is kept; the other's recordings move either way.
  for (const keptOn of ['a', 'b'] as const) {
    it(`moves the recordings of a merged copy with its takes, keeping the copy on ${keptOn}`, async () => {
      nextIds.push(keptOn === 'a' ? 'song-1' : 'song-2', 'take-a')
      const onA = await addSong(song('Song A', 'same file'))
      const takeA = await addTake(take(onA.id, 0))
      await record(takeA.id, onA.id)
      await on('b')
      nextIds.push(keptOn === 'b' ? 'song-1' : 'song-2', 'take-b')
      const onB = await addSong(song('Song A', 'same file'))
      const takeB = await addTake(take(onB.id, 1))
      await record(takeB.id, onB.id)

      await on('a')
      await syncOnce(server.remote())
      await on('b')
      await syncOnce(server.remote())
      await on('a')
      await syncOnce(server.remote())

      for (const device of ['a', 'b'] as const) {
        await on(device)
        await syncOnce(server.remote())
        const own = device === 'a' ? takeA : takeB
        const id = device === keptOn ? own.id : `${own.id}.m`
        expect((await listTakes('song-1')).some((t) => t.id === id), device).toBe(true)
        expect((await getRecording(id))?.songId, device).toBe('song-1')
        if (device !== keptOn) expect(await getRecording(own.id), device).toBeUndefined()
      }
    })
  }

  it('makes one song of the same file added on both devices, with both histories', async () => {
    const onA = await addSong(song('Song A', 'same file'))
    await addTake(take(onA.id, 0))
    await on('b')
    const onB = await addSong(song('Song A', 'same file'))
    await addTake(take(onB.id, 1))

    await on('a')
    await syncOnce(server.remote())
    await on('b')
    await syncOnce(server.remote())
    await on('a')
    await syncOnce(server.remote())
    await on('b')
    await syncOnce(server.remote())

    const kept = onA.id < onB.id ? onA.id : onB.id
    for (const device of ['a', 'b'] as const) {
      await on(device)
      const list = await listSongs()
      expect(list.map((s) => s.id), device).toEqual([kept])
      expect((await listTakes(kept)).map((t) => t.trackIndex).sort(), device).toEqual([0, 1])
    }
  })

  it('keeps the lists of both copies of the same file', async () => {
    const onA = await addSong(song('Song A', 'same file'))
    await saveSongLists(new Map([[onA.id, { 'Gig set': 0 }]]))
    await on('b')
    const onB = await addSong(song('Song A', 'same file'))
    await saveSongLists(new Map([[onB.id, { Warmup: 2 }]]))

    for (let round = 0; round < 3; round++) {
      await on('a')
      await syncOnce(server.remote())
      await on('b')
      await syncOnce(server.remote())
    }

    for (const device of ['a', 'b'] as const) {
      await on(device)
      const list = await listSongs()
      expect(list, device).toHaveLength(1)
      expect(list[0].lists, device).toEqual({ 'Gig set': 0, Warmup: 2 })
    }
  })

  it('leaves the library as it was while offline, and catches up after', async () => {
    await addSong(song('Song A'))
    server.offline = true
    await expect(syncOnce(server.remote())).rejects.toThrow('Failed to fetch')
    expect(await listSongs()).toHaveLength(1)
    server.offline = false
    expect((await syncOnce(server.remote())).sent).toBe(1)
  })

  it('sends a whole library again after a different account signs in', async () => {
    await addSong(song('Song A'))
    await syncOnce(server.remote('user-1'))
    const other = new FakeServer()
    expect((await syncOnce(other.remote('user-2'))).sent).toBe(1)
  })

  it('sends a library saved before sync existed', async () => {
    // The library as the previous version of the app left it.
    const old = await openDB('riffmaster', 2, {
      upgrade(database) {
        database.createObjectStore('songs', { keyPath: 'id' }).createIndex('hash', 'hash')
        database.createObjectStore('files')
        database.createObjectStore('takes', { keyPath: 'id' }).createIndex('songId', 'songId')
      },
    })
    const { id, ...rest } = await (async () => {
      await on('b')
      const made = await addSong(song('Old song', 'old tab'))
      await on('a')
      return made
    })()
    await old.put('songs', { id, ...rest })
    await old.put('files', file('old tab'), id)
    await old.put('takes', { ...take(id), id: 'take-1' })
    old.close()

    expect((await syncOnce(server.remote())).sent).toBe(2)
    expect(text(server.files.get(rest.hash)!)).toBe('old tab')
  })

  it('carries routines between devices, the newer version winning, and their deletion', async () => {
    const made: Routine = {
      id: 'r1',
      name: 'Gig set',
      description: 'Before the gig',
      author: 'Claude',
      createdAt: 1000,
      updatedAt: 1000,
      deletedAt: null,
      steps: [{ id: 's', kind: 'focus', songId: 'x', title: 'Song', trackIndex: 0, bars: { first: 0, last: 3 }, speed: 0.8, minutes: 5, note: '' }],
    }
    // Written straight to the server, as the MCP server does.
    server.routines.set('r1', { id: 'r1', updatedAt: 1000, record: made, modified: '2026-01-01T00:00:00.000Z' })
    expect((await syncOnce(server.remote())).changed).toBe(true)
    expect((await listRoutines()).map((routine) => routine.name)).toEqual(['Gig set'])

    // An older version arriving later changes nothing.
    server.routines.set('r1', { id: 'r1', updatedAt: 900, record: { ...made, name: 'Old' }, modified: '2026-01-02T00:00:00.000Z' })
    await syncOnce(server.remote())
    expect((await listRoutines())[0].name).toBe('Gig set')

    await deleteRoutine('r1', 5000)
    expect(await listRoutines()).toEqual([])
    expect((await syncOnce(server.remote())).sent).toBe(1)
    await on('b')
    await syncOnce(server.remote())
    expect(await listRoutines()).toEqual([])
    expect(server.routines.get('r1')?.updatedAt).toBe(5000)
  })

  it('leaves out a routine record it cannot use', async () => {
    server.routines.set('bad', { id: 'bad', updatedAt: 1, record: 'not a routine', modified: '2026-01-01T00:00:00.000Z' })
    server.routines.set('odd', {
      id: 'odd',
      updatedAt: 2,
      record: { name: 42, steps: [{ id: 'a' }, { id: 'b', songId: 'x', minutes: 900, speed: -1 }] },
      modified: '2026-01-01T00:00:01.000Z',
    })
    await syncOnce(server.remote())
    const [odd] = await listRoutines()
    expect(odd).toMatchObject({ id: 'odd', name: 'Routine', deletedAt: null })
    expect(odd.steps).toEqual([{ id: 'b', kind: 'focus', songId: 'x', title: 'Song', trackIndex: null, bars: null, speed: null, minutes: 60, note: '' }])
  })

  it('keeps routines waiting while the project has no table for them, and still syncs songs', async () => {
    server.routinesTable = false
    await addSong(song('Song A'))
    await saveRoutine({ id: 'r2', name: 'Mine', description: '', author: '', createdAt: 1, updatedAt: 1, deletedAt: null, steps: [] })
    expect((await syncOnce(server.remote())).sent).toBe(1)
    server.routinesTable = true
    expect((await syncOnce(server.remote())).sent).toBe(1)
    expect(server.routines.has('r2')).toBe(true)
  })

  it('reads in pages', async () => {
    for (let i = 0; i < 520; i++) await addSong(song(`Song ${i}`))
    await syncOnce(server.remote())
    await on('b')
    await syncOnce(server.remote())
    expect(await listSongs()).toHaveLength(520)
  }, 60000)
})
