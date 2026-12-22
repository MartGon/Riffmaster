import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import { writeZip } from '../lib/zip'
import { BackupError, backupFileName, backupSummary, makeBackup, readBackup, restoreBackup } from './backup'
import {
  addSong,
  addTake,
  db,
  deleteRoutine,
  deleteSong,
  getRecording,
  hasOriginal,
  listRoutines,
  listSongs,
  listTakes,
  openSong,
  resetConnection,
  saveEditedSong,
  saveSongAudio,
  songAudioData,
  songAudioInfo,
  saveRecording,
  saveRoutine,
  saveSongLists,
  saveSongSettings,
} from './db'
import type { Routine, TakeRecord } from './types'

const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer
const text = (data: ArrayBuffer) => new TextDecoder().decode(data)

const song = (title: string, content = title) => ({ title, artist: 'Someone', fileName: `${title}.gp`, data: bytes(content) })

const take = (songId: string, at: number): Omit<TakeRecord, 'id'> => ({
  songId,
  at,
  trackIndex: 0,
  speed: 0.8,
  startBar: 0,
  endBar: 3,
  scored: 10,
  onTime: 7,
  early: 1,
  late: 1,
  missed: 1,
  accuracy: 0.9,
  bars: { 0: { scored: 5, missed: 1, offTime: 1 }, 2: { scored: 5, missed: 0, offTime: 1 } },
  trainer: false,
  rhythm: true,
  timing: { sitting: at, stringChange: { n: 4, ms: 12, spots: [1, 2] }, bias: { n: 9, ms: -5 } },
  durationMs: 30_000,
})

const routine = (id: string, songId: string, updatedAt = 1000): Routine => ({
  id,
  name: 'Gig prep',
  description: '',
  author: 'Claude',
  createdAt: updatedAt,
  updatedAt,
  deletedAt: null,
  steps: [{ id: 's1', kind: 'focus', songId, title: 'Alpha', trackIndex: 0, bars: { first: 1, last: 2 }, speed: 0.8, minutes: 5, note: '' }],
})

async function freshDevice() {
  await resetConnection()
  globalThis.indexedDB = new IDBFactory()
}

async function outboxKeys(): Promise<string[]> {
  return (await (await db()).getAllKeys('outbox')).sort()
}

async function clearOutbox() {
  await (await db()).clear('outbox')
}

/** A library with an edited song on a list, its history and a recording, another song and a routine. */
async function fillLibrary() {
  const alpha = await addSong(song('Alpha'), 1000)
  const beta = await addSong(song('Beta'), 1100)
  await saveEditedSong(alpha.id, bytes('Alpha edited'), { title: 'Alpha', artist: 'Someone' }, 1200)
  await saveSongSettings(alpha.id, { speed: 0.75, trackIndex: 1, mutedTracks: [2], soloTracks: [], volumes: { 1: 1.2 }, pitch: -1, mixes: [{ name: 'No drums', muted: [3], solo: [], volumes: { 0: 0.5 }, metronome: true }] }, 1300)
  await saveSongLists(new Map([[alpha.id, { 'Gig set': 0 }]]), 1400)
  const first = await addTake(take(alpha.id, 2000))
  const second = await addTake(take(alpha.id, 3000))
  await saveRecording({ takeId: second.id, songId: alpha.id, at: 3000, wav: bytes('RIFF sound'), songStartMs: 10, startTick: 960, endTick: 3840, speed: 0.8, trackIndex: 0 })
  await saveRoutine(routine('r1', alpha.id))
  return { alpha, beta, first, second }
}

beforeEach(freshDevice)

describe('library backup', () => {
  it('names the file after the day it was made', () => {
    expect(backupFileName(new Date(2026, 11, 7, 23, 59).getTime())).toBe('riffmaster-backup-2026-12-07.zip')
  })

  it('sums up what a backup would hold', async () => {
    await fillLibrary()
    expect(await backupSummary()).toEqual({ songs: 2, takes: 2, routines: 1, recordings: 1, tabBytes: 'Alpha edited'.length + 'Beta'.length, recordingBytes: 'RIFF sound'.length, songAudio: 0, songAudioBytes: 0 })
  })

  it('restores everything on an empty device', async () => {
    const { alpha, beta, first, second } = await fillLibrary()
    const { blob } = await makeBackup({ recordings: true, songAudio: true }, 5000)

    await freshDevice()
    const contents = await readBackup(blob)
    expect(contents.createdAt).toBe(5000)
    expect(contents.summary).toMatchObject({ songs: 2, takes: 2, routines: 1, recordings: 1 })
    const report = await restoreBackup(contents, 6000)
    expect(report).toEqual({ songsAdded: 2, songsHere: 0, takesAdded: 2, routinesAdded: 1, recordingsAdded: 1, recordingsLeftOut: 0, songAudioAdded: 0, damaged: [] })

    const songs = await listSongs()
    expect(songs.map((item) => item.id).sort()).toEqual([alpha.id, beta.id].sort())
    const restored = songs.find((item) => item.id === alpha.id)!
    expect(restored.settings).toEqual({ speed: 0.75, trackIndex: 1, mutedTracks: [2], soloTracks: [], volumes: { 1: 1.2 }, pitch: -1, mixes: [{ name: 'No drums', muted: [3], solo: [], volumes: { 0: 0.5 }, metronome: true }] })
    expect(restored.lists).toEqual({ 'Gig set': 0 })
    expect(restored.updatedAt).toBe(6000)
    expect(text((await openSong(alpha.id))!.data)).toBe('Alpha edited')
    expect(await hasOriginal(alpha.id)).toBe(true)
    expect(await hasOriginal(beta.id)).toBe(false)
    expect((await listTakes(alpha.id)).map((item) => item.id)).toEqual([first.id, second.id])
    expect((await listTakes(alpha.id))[0]).toEqual({ ...take(alpha.id, 2000), id: first.id })
    expect(text((await getRecording(second.id))!.wav)).toBe('RIFF sound')
    expect((await listRoutines()).map((item) => item.id)).toEqual(['r1'])
    // Sync sends all of it, as if it had been added here.
    expect(await outboxKeys()).toEqual([`routine:r1`, `song:${alpha.id}`, `song:${beta.id}`, `take:${first.id}`, `take:${second.id}`].sort())
  })

  it("keeps a song's own recording, with how it lines up, where the song has none", async () => {
    const { alpha, beta } = await fillLibrary()
    await saveSongAudio(alpha.id, { name: 'Alpha (live).mp3', type: 'audio/mpeg', data: bytes('ID3 the band') })
    const info = (await songAudioInfo(alpha.id))!
    const recording = { hash: info.hash, anchors: [{ tick: 0, ms: 1200 }], source: 'auto' as const, on: true, volume: 0.8, muteTab: true, backing: true }
    await saveSongSettings(alpha.id, { ...(await openSong(alpha.id))!.song.settings, recording })
    const { blob } = await makeBackup({ recordings: false, songAudio: true })
    expect(text(await blob.arrayBuffer())).toContain('songs/Alpha (live).mp3')
    const { blob: without } = await makeBackup({ recordings: false, songAudio: false })

    await freshDevice()
    const contents = await readBackup(blob)
    expect(contents.summary).toMatchObject({ songAudio: 1, songAudioBytes: 'ID3 the band'.length })
    expect((await restoreBackup(contents)).songAudioAdded).toBe(1)
    expect(text((await songAudioData(alpha.id))!)).toBe('ID3 the band')
    expect(await songAudioInfo(alpha.id)).toMatchObject({ name: 'Alpha (live).mp3', type: 'audio/mpeg', hash: info.hash })
    expect((await openSong(alpha.id))!.song.settings.recording).toEqual(recording)
    expect(await songAudioInfo(beta.id)).toBeUndefined()

    await freshDevice()
    expect((await readBackup(without)).summary.songAudio).toBe(0)
  })

  it('keeps the version without guitar with the recording it was lined up with', async () => {
    const { alpha } = await fillLibrary()
    const band = await saveSongAudio(alpha.id, { name: 'Alpha.mp3', type: 'audio/mpeg', data: bytes('ID3 the band') })
    await saveSongAudio(alpha.id, { name: 'Alpha (no guitar).mp3', type: 'audio/mpeg', data: bytes('ID3 no guitar') }, 1000, 'backing', { offsetMs: -1250, bandHash: band.hash })
    const { blob } = await makeBackup({ recordings: false, songAudio: true })

    await freshDevice()
    const contents = await readBackup(blob)
    expect(contents.summary).toMatchObject({ songAudio: 1, songAudioBytes: 'ID3 the band'.length + 'ID3 no guitar'.length })
    await restoreBackup(contents)
    expect(text((await songAudioData(alpha.id, 'backing'))!)).toBe('ID3 no guitar')
    expect(await songAudioInfo(alpha.id, 'backing')).toMatchObject({ name: 'Alpha (no guitar).mp3', offsetMs: -1250, bandHash: band.hash })
  })

  it('leaves recordings out when asked to', async () => {
    await fillLibrary()
    const { blob } = await makeBackup({ recordings: false, songAudio: false })
    await freshDevice()
    const contents = await readBackup(blob)
    expect(contents.summary.recordings).toBe(0)
    expect((await restoreBackup(contents)).recordingsAdded).toBe(0)
  })

  it('changes nothing when restored where it was made', async () => {
    await fillLibrary()
    const { blob } = await makeBackup({ recordings: true, songAudio: true })
    await clearOutbox()
    const report = await restoreBackup(await readBackup(blob))
    expect(report).toEqual({ songsAdded: 0, songsHere: 2, takesAdded: 0, routinesAdded: 0, recordingsAdded: 0, recordingsLeftOut: 1, songAudioAdded: 0, damaged: [] })
    expect(await outboxKeys()).toEqual([])
  })

  it('keeps a song that is already here under another id, and moves the history to it', async () => {
    const { alpha, second } = await fillLibrary()
    const { blob } = await makeBackup({ recordings: true, songAudio: true })

    await freshDevice()
    // The same file, added on this device on its own, on another list.
    const here = await addSong({ ...song('Alpha', 'Alpha edited'), title: 'My Alpha' }, 500)
    await saveSongLists(new Map([[here.id, { 'Warm-up': 0 }]]), 600)
    const report = await restoreBackup(await readBackup(blob), 7000)
    expect(report).toMatchObject({ songsAdded: 1, songsHere: 1, takesAdded: 2, routinesAdded: 1, recordingsAdded: 1 })

    const songs = await listSongs()
    expect(songs).toHaveLength(2)
    expect(songs.some((item) => item.id === alpha.id)).toBe(false)
    const kept = songs.find((item) => item.id === here.id)!
    expect(kept.title).toBe('My Alpha')
    expect(kept.lists).toEqual({ 'Warm-up': 0, 'Gig set': 0 })
    expect((await listTakes(here.id)).map((item) => item.id).sort()).toEqual(
      (await listTakes(here.id)).map((item) => item.id).filter((id) => id.endsWith('.m')).sort(),
    )
    expect(await getRecording(`${second.id}.m`)).toMatchObject({ songId: here.id })
    expect((await listRoutines())[0].steps[0].songId).toBe(here.id)
  })

  it('brings back a song and a routine removed since the backup', async () => {
    const { alpha } = await fillLibrary()
    const { blob } = await makeBackup({ recordings: true, songAudio: true })
    await deleteSong(alpha.id, 8000)
    await deleteRoutine('r1', 8000)
    await clearOutbox()

    const report = await restoreBackup(await readBackup(blob), 7000)
    expect(report).toMatchObject({ songsAdded: 1, songsHere: 1, takesAdded: 2, routinesAdded: 1, recordingsAdded: 1 })
    const restored = (await listSongs()).find((item) => item.id === alpha.id)!
    // Newer than the removal, so sync does not remove it again.
    expect(restored.updatedAt).toBe(8001)
    expect((await listRoutines())[0].updatedAt).toBeGreaterThan(8000)
    expect(await outboxKeys()).toContain(`song:${alpha.id}`)
  })

  it('keeps a routine that is here as it is', async () => {
    const { alpha } = await fillLibrary()
    const { blob } = await makeBackup({ recordings: false, songAudio: false })
    await saveRoutine({ ...routine('r1', alpha.id, 9000), name: 'Changed here' })
    await restoreBackup(await readBackup(blob))
    expect((await listRoutines())[0].name).toBe('Changed here')
  })

  it('restores the other songs when one file in the backup is damaged', async () => {
    await fillLibrary()
    const { blob } = await makeBackup({ recordings: false, songAudio: false })
    const data = new Uint8Array(await blob.arrayBuffer())
    // The local header's name is followed straight by the tab's bytes. Searched as bytes:
    // decoded as text, the binary headers around it would shift the place.
    const marker = new TextEncoder().encode('tabs/Beta.gpBeta')
    const at = data.findIndex((_, i) => marker.every((byte, j) => data[i + j] === byte))
    expect(at).toBeGreaterThan(0)
    const where = at + 'tabs/Beta.gp'.length
    data[where] ^= 0xff

    await freshDevice()
    const report = await restoreBackup(await readBackup(new Blob([data])))
    expect(report.damaged).toEqual(['Beta'])
    expect((await listSongs()).map((item) => item.title)).toEqual(['Alpha'])
  })

  it('refuses files that are not a backup it can read', async () => {
    await expect(readBackup(new Blob(['not a zip at all']))).rejects.toThrow(BackupError)
    await expect(readBackup(writeZip([{ name: 'tabs/a.gp', data: bytes('a') }]))).rejects.toThrow('not a RiffMaster backup')
    const newer = writeZip([{ name: 'riffmaster-backup.json', data: bytes(JSON.stringify({ format: 'riffmaster-backup', version: 99 })) }])
    await expect(readBackup(newer)).rejects.toThrow('newer version')
    const broken = writeZip([{ name: 'riffmaster-backup.json', data: bytes('{') }])
    await expect(readBackup(broken)).rejects.toThrow('damaged')
  })

  it('leaves out records it cannot use', async () => {
    const manifest = {
      format: 'riffmaster-backup',
      version: 1,
      createdAt: 1,
      songs: [
        { id: 'good', title: 'Good', artist: '', fileName: 'good.gp', file: 'tabs/good.gp', settings: { speed: 'fast', mutedTracks: [1, -1, 'x'] }, lists: { ' bad name ': 1, Fine: 2 } },
        { id: 'nofile', title: 'No file', file: 'tabs/missing.gp' },
        { id: 'gone', title: 'Gone', file: 'tabs/good.gp', deletedAt: 5 },
        'nonsense',
      ],
      takes: [{ ...take('good', 10), id: 't1' }, { ...take('good', 11), id: 't2', accuracy: 7 }, { id: 't3' }],
      routines: [{ id: 'r', updatedAt: 1, steps: [] }, { id: 'old', updatedAt: 1, deletedAt: 2, steps: [] }, null],
      recordings: [{ takeId: 't1', songId: 'good', file: 'recordings/none.wav', at: 1 }],
      findNoteBest: { game: 12, bad: -1 },
      chordSwaps: [
        { at: 5, chords: ['Am', 'C'], seconds: 60, swaps: 20 },
        { at: 6, chords: ['Am', 'nothing'], seconds: 60, swaps: 20 },
      ],
    }
    const blob = writeZip([
      { name: 'riffmaster-backup.json', data: bytes(JSON.stringify(manifest)) },
      { name: 'tabs/good.gp', data: bytes('good') },
    ])
    const contents = await readBackup(blob)
    expect(contents.summary).toMatchObject({ songs: 1, takes: 1, routines: 1, recordings: 0 })
    expect(contents.manifest.chordSwaps.map((item) => item.at)).toEqual([5])
    await restoreBackup(contents)
    const [restored] = await listSongs()
    expect(restored.settings).toMatchObject({ speed: 1, mutedTracks: [1] })
    expect(restored.lists).toEqual({ Fine: 2 })
    expect(restored.hash).toHaveLength(64)
    expect((await listTakes('good')).map((item) => item.id)).toEqual(['t1'])
  })

  it('gives tabs with the same name their own place in the file', async () => {
    await addSong({ ...song('Same', 'one'), fileName: 'song.gp' })
    await addSong({ ...song('Same', 'two'), fileName: 'song.gp' })
    await addSong({ ...song('Odd', 'three'), fileName: 'a/b:c?.gp' })
    const { blob } = await makeBackup({ recordings: false, songAudio: false })
    const names = text(await blob.arrayBuffer())
    expect(names).toContain('tabs/song.gp')
    expect(names).toContain('tabs/song (2).gp')
    expect(names).toContain('tabs/a_b_c_.gp')
    await freshDevice()
    expect((await restoreBackup(await readBackup(blob))).songsAdded).toBe(3)
  })
})
