import type * as alphaTab from '@coderline/alphatab'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { deleteSongAudio, saveSongAudio, songAudioData, songAudioInfo } from '../library/db'
import type { RecordingSettings, SongAudioInfo, SongAudioPart } from '../library/types'
import { audioContextOf } from '../player/usePlayer'
import { buildTimeline } from '../practice/expectedNotes'
import { median } from '../tuner/tuning'
import { align, recordingFeatures, tabFeatures } from './align'
import { AudioDecodeError, decodeForAnalysis } from './decode'
import { findOffset, onsetEnvelope } from './offset'
import { cleanRecordingSettings, newRecordingSettings } from './settings'
import { type Anchor, buildSyncMap, replaceAnchors, shiftAnchors, type SyncMap } from './syncMap'
import { tabSounds } from './tabSounds'

/**
 * A song's own recording, played along with the tab. The tab stays in
 * charge: its synthesizer keeps the time, and the recording follows the
 * playback position through the sync map, sped up or slowed down without
 * changing its pitch so that it runs at the tab's tempo and the chosen speed.
 * The tab's instruments can be silenced meanwhile; the metronome and the
 * count-in stay. A version with the guitar taken out can play in place of
 * the full band: it is lined up with the full band's file once, and plays
 * through the same anchors, moved by however much later it starts.
 */

/** Further apart than this, in seconds, the recording jumps to its place; closer, it catches up by running a little faster or slower. */
const JUMP_SEC = 0.12
const STEADY_SEC = 0.015
/** Most the speed is changed by to catch up. */
const CATCH_UP = 0.1
/** Readings of the song's clock the recording is timed by. */
const READINGS = 8
/** With no position for this long, in ms, the song is taken to have stopped moving (a count-in, wait mode). */
const STALE_MS = 400
/** How far before the bar tapping starts, in seconds of the recording. */
const TAP_LEAD_SEC = 3

export interface RecordingState {
  /** The recording kept on this device for the song open, if any. */
  info: SongAudioInfo | null
  /** Its version without guitar, if this device has one. */
  backing: SongAudioInfo | null
  settings: RecordingSettings | undefined
  /** Length of the recording, once the browser has read it. */
  durationMs: number | null
  /** Adding the recording, lining it up with the tab, or adding the version without guitar. */
  busy: 'adding' | 'aligning' | 'backing' | null
  /** How far adding or lining up has got, 0 to 1. */
  progress: number
  error: string | null
  /** What the last line-up found, for saying how sure it is. */
  aligned: { confidence: number; keyShift: number } | null
  /** Bars being tapped in: the bar to tap next, as an index into the bars in playback order, and the taps so far. */
  tapping: { next: number; bar: number; taps: Anchor[] } | null
}

interface Options {
  api: alphaTab.AlphaTabApi | null
  songId: string | null
  /** The recording settings the song was opened with. */
  opened: RecordingSettings | undefined
  playing: boolean
  speed: number
  masterVolume: number
  /** Whether the recording may sound now: not in wait mode, while listening back to a take or while editing. */
  allowed: boolean
  setInstrumentsMuted: (muted: boolean) => void
}

const initial: RecordingState = { info: null, backing: null, settings: undefined, durationMs: null, busy: null, progress: 0, error: null, aligned: null, tapping: null }

function makeAudio(): HTMLAudioElement {
  const audio = document.createElement('audio')
  audio.preload = 'auto'
  // In the page, as alphaTab keeps its own, so it can be found when checking the app.
  audio.className = 'song-recording'
  audio.hidden = true
  document.body.appendChild(audio)
  // Speeding the recording up or down keeps its pitch; older engines have their own name for it.
  const element = audio as HTMLAudioElement & { webkitPreservesPitch?: boolean; mozPreservesPitch?: boolean }
  element.preservesPitch = true
  element.webkitPreservesPitch = true
  element.mozPreservesPitch = true
  return audio
}

export function useRecording({ api, songId, opened, playing, speed, masterVolume, allowed, setInstrumentsMuted }: Options) {
  const [state, setState] = useState<RecordingState>(() => ({ ...initial, settings: cleanRecordingSettings(opened) }))
  // Another song: its settings as it was opened. Later changes are this hook's own, so only the song matters.
  const [stateFor, setStateFor] = useState(songId)
  if (stateFor !== songId) {
    setStateFor(songId)
    setState({ ...initial, settings: cleanRecordingSettings(opened) })
  }
  const stateRef = useRef(state)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const audio = () => (audioRef.current ??= makeAudio())
  /** (page clock − song clock) of the latest positions, and when the last came. */
  const clock = useRef<{ readings: number[]; at: number }>({ readings: [], at: 0 })
  const songRef = useRef(songId)
  /** The sound of each part on this device, ready to play. */
  const urls = useRef<Record<SongAudioPart, string | null>>({ band: null, backing: null })
  /** The part wanted, and how much later than the full band's file the version without guitar runs, in ms. */
  const wanted = useRef<SongAudioPart>('band')
  const backingOffset = useRef(0)
  /** How much later than the full band's file the part playing runs. */
  const offset = useRef(0)

  /** Gives the player the part wanted, or the full band when there is no other. */
  const choose = useCallback(() => {
    const element = audio()
    const part = wanted.current === 'backing' && urls.current.backing ? 'backing' : 'band'
    const url = urls.current[part]
    offset.current = part === 'backing' ? backingOffset.current : 0
    if (url === element.getAttribute('src')) return
    element.pause()
    if (url) element.src = url
    else {
      element.removeAttribute('src')
      element.load()
    }
  }, [])

  /** Keeps a part's sound to play, in place of what it had; none takes it away. */
  const setSound = useCallback(
    (part: SongAudioPart, sound: { data: ArrayBuffer; type: string } | null) => {
      const old = urls.current[part]
      urls.current[part] = sound ? URL.createObjectURL(new Blob([sound.data], { type: sound.type })) : null
      choose()
      if (old) URL.revokeObjectURL(old)
    },
    [choose],
  )

  // A song opened: its recording, if this device has one, is made ready to play.
  useEffect(() => {
    songRef.current = songId
    setSound('backing', null)
    setSound('band', null)
    if (!songId) return
    let current = true
    void (async () => {
      const [info, data, backing, backingData] = await Promise.all([songAudioInfo(songId), songAudioData(songId), songAudioInfo(songId, 'backing'), songAudioData(songId, 'backing')])
      if (!current || !info || !data) return
      const both = backing && backingData ? backing : null
      setState((s) => ({ ...s, info, backing: both }))
      if (both) setSound('backing', { data: backingData!, type: both.type })
      setSound('band', { data, type: info.type })
    })().catch(() => current && setState((s) => ({ ...s, error: 'The recording could not be read in this browser.' })))
    return () => {
      current = false
    }
  }, [songId, setSound])

  useEffect(() => {
    const element = audio()
    const onMeta = () => setState((s) => ({ ...s, durationMs: Number.isFinite(element.duration) ? element.duration * 1000 : null }))
    element.addEventListener('loadedmetadata', onMeta)
    return () => {
      element.removeEventListener('loadedmetadata', onMeta)
      element.pause()
    }
  }, [])

  const { info, settings, tapping } = state
  /** The anchors for the file on this device: those made for another file do not fit it. */
  const anchors = useMemo(() => (settings && info && settings.hash === info.hash ? settings.anchors : []), [settings, info])
  const active = !!(info && settings?.on && allowed)
  const part: SongAudioPart = settings?.backing && state.backing ? 'backing' : 'band'

  // The part chosen plays from where the other was: the next sync puts it there.
  useEffect(() => {
    wanted.current = part
    backingOffset.current = state.backing?.offsetMs ?? 0
    choose()
  }, [part, state.backing, choose])

  // The tab's instruments are silent while the recording plays in their place.
  useEffect(() => {
    setInstrumentsMuted(active && !!settings?.muteTab)
  }, [active, settings?.muteTab, setInstrumentsMuted])
  useEffect(() => () => setInstrumentsMuted(false), [setInstrumentsMuted])

  useEffect(() => {
    audio().volume = Math.max(0, Math.min(1, (settings?.volume ?? 1) * masterVolume))
  }, [settings?.volume, masterVolume])

  /** The map for the tab loaded now; made again when the tab or the anchors change. */
  const mapRef = useRef<{ lookup: unknown; anchors: Anchor[]; map: SyncMap; tickAt: (ms: number) => number } | null>(null)
  const syncMap = useCallback(() => {
    const lookup = api?.tickCache
    if (!lookup) return null
    const kept = mapRef.current
    if (kept && kept.lookup === lookup && kept.anchors === anchors) return kept
    const timeline = buildTimeline(lookup)
    mapRef.current = { lookup, anchors, map: buildSyncMap(anchors, timeline.msAt, timeline.tickAt), tickAt: timeline.tickAt }
    return mapRef.current
  }, [api, anchors])

  const live = useRef({ active, playing, speed, tapping: false })
  useEffect(() => {
    stateRef.current = state
    live.current = { active, playing, speed, tapping: tapping !== null }
  })

  /** Puts the recording where the tab is, at the pace it should run. */
  const sync = useCallback(() => {
    const element = audio()
    const { active, playing, speed, tapping } = live.current
    if (tapping) return
    const stop = () => {
      if (!element.paused) element.pause()
    }
    const now = performance.now()
    if (!active || !playing || !element.src || clock.current.readings.length === 0 || now - clock.current.at > STALE_MS) return stop()
    const found = syncMap()
    if (!found) return stop()
    const tick = found.tickAt((now - median(clock.current.readings)) * speed)
    const target = (found.map.recordingMs(tick) + offset.current) / 1000
    const duration = Number.isFinite(element.duration) ? element.duration : Infinity
    if (target < 0 || target >= duration) return stop()
    const rate = Math.max(0.25, Math.min(4, found.map.pace(tick) * speed))
    if (element.paused) {
      element.currentTime = target
      element.playbackRate = rate
      element.play().catch(() => {})
      return
    }
    const off = element.currentTime - target
    if (Math.abs(off) > JUMP_SEC) {
      element.currentTime = target
      element.playbackRate = rate
      return
    }
    const wanted = rate * (1 + (Math.abs(off) < STEADY_SEC ? 0 : Math.max(-CATCH_UP, Math.min(CATCH_UP, -off))))
    // Each change of speed can be heard a little, so small ones are left out.
    if (Math.abs(element.playbackRate - wanted) > 0.003) element.playbackRate = wanted
  }, [syncMap])

  // The song's clock, from the player's positions; a jump (a seek, the turn of a loop) starts it afresh.
  useEffect(() => {
    if (!api) return
    const onPosition = (args: alphaTab.synth.PositionChangedEventArgs) => {
      const reading = performance.now() - args.currentTime
      const readings = clock.current.readings
      if (args.isSeek || (readings.length > 0 && Math.abs(reading - median(readings)) > 150)) readings.length = 0
      if (args.isSeek) {
        clock.current.at = 0
        sync()
        return
      }
      readings.push(reading)
      if (readings.length > READINGS) readings.shift()
      clock.current.at = performance.now()
      sync()
    }
    const onState = () => {
      clock.current = { readings: [], at: 0 }
      sync()
    }
    api.playerPositionChanged.on(onPosition)
    api.playerStateChanged.on(onState)
    return () => {
      api.playerPositionChanged.off(onPosition)
      api.playerStateChanged.off(onState)
    }
  }, [api, sync])

  useEffect(() => {
    sync()
    if (!playing || !active) return
    const timer = window.setInterval(sync, 100)
    return () => window.clearInterval(timer)
  }, [playing, active, speed, anchors, sync])

  // iOS lets a page start audio only from a tap. The first tap or key after a
  // recording is loaded starts it silently for a moment, which allows it later.
  useEffect(() => {
    if (!info) return
    const element = audio()
    let primed = false
    const prime = () => {
      if (primed || !element.paused) return
      primed = true
      element.muted = true
      element
        .play()
        .then(() => {
          if (live.current.tapping || (live.current.active && live.current.playing)) return
          element.pause()
        })
        .catch(() => {})
        .finally(() => {
          element.muted = false
        })
    }
    document.addEventListener('pointerdown', prime, true)
    document.addEventListener('keydown', prime, true)
    return () => {
      document.removeEventListener('pointerdown', prime, true)
      document.removeEventListener('keydown', prime, true)
    }
  }, [info])

  const change = useCallback((next: Partial<RecordingSettings>) => {
    setState((s) => (s.settings ? { ...s, settings: { ...s.settings, ...next } } : s))
  }, [])

  /** Lines the recording up with the tab by listening to both. */
  const lineUp = useCallback(async () => {
    const id = songRef.current
    const lookup = api?.tickCache
    if (!id || !lookup) return
    setState((s) => ({ ...s, busy: 'aligning', progress: 0, error: null }))
    try {
      const data = await songAudioData(id)
      if (!data) throw new AudioDecodeError('The recording is no longer on this device.')
      const { samples } = await decodeForAnalysis(data)
      if (songRef.current !== id) return
      setState((s) => ({ ...s, progress: 0.1 }))
      const heard = await recordingFeatures(samples, (share) => songRef.current === id && setState((s) => ({ ...s, progress: 0.1 + share * 0.75 })))
      const { sounds, totalMs, bars } = tabSounds(lookup)
      const result = await align(tabFeatures(sounds, totalMs), heard, bars)
      if (songRef.current !== id) return
      setState((s) => ({
        ...s,
        busy: null,
        progress: 1,
        aligned: { confidence: result.confidence, keyShift: result.keyShift },
        settings: s.settings ? { ...s.settings, anchors: result.anchors, source: 'auto' } : s.settings,
      }))
    } catch (error) {
      if (songRef.current !== id) return
      const message = error instanceof AudioDecodeError ? error.message : `The recording could not be lined up (${error instanceof Error ? error.message : String(error)}).`
      setState((s) => ({ ...s, busy: null, error: message }))
    }
  }, [api])

  /** Keeps an audio file as the song's recording, in place of any it had, and lines it up. */
  const add = useCallback(
    async (file: File) => {
      const id = songRef.current
      if (!id) return
      setState((s) => ({ ...s, busy: 'adding', progress: 0, error: null }))
      try {
        const data = await file.arrayBuffer()
        // Checked before it is kept: a file the browser cannot play is of no use.
        await decodeForAnalysis(data.slice(0)).catch(() => {
          throw new AudioDecodeError('This file could not be read as audio. MP3, M4A, WAV, OGG and FLAC files usually work.')
        })
        const info = await saveSongAudio(id, { name: file.name, type: file.type || 'audio/mpeg', data })
        if (songRef.current !== id) return
        // A version without guitar made from another file is gone with it.
        const backing = stateRef.current.backing?.bandHash === info.hash ? stateRef.current.backing : null
        if (!backing) setSound('backing', null)
        setSound('band', { data, type: info.type })
        const keep = stateRef.current.settings
        const settings = newRecordingSettings(info.hash, keep)
        setState((s) => ({ ...s, info, backing, settings, busy: null, aligned: null }))
        // The same file again keeps how it was lined up.
        if (!(keep && keep.hash === info.hash && keep.anchors.length > 0)) await lineUp()
      } catch (error) {
        if (songRef.current !== id) return
        const message = error instanceof AudioDecodeError ? error.message : `The recording could not be kept in this browser (${error instanceof Error ? error.message : String(error)}).`
        setState((s) => ({ ...s, busy: null, error: message }))
      }
    },
    [lineUp, setSound],
  )

  /**
   * Keeps an audio file as the recording without guitar, lined up with the
   * full band's file by where things start in both, and plays it.
   */
  const addBacking = useCallback(
    async (file: File) => {
      const id = songRef.current
      const band = stateRef.current.info
      if (!id || !band) return
      setState((s) => ({ ...s, busy: 'backing', progress: 0, error: null }))
      try {
        const data = await file.arrayBuffer()
        const heard = await decodeForAnalysis(data.slice(0)).catch(() => {
          throw new AudioDecodeError('This file could not be read as audio. MP3, M4A, WAV, OGG and FLAC files usually work.')
        })
        const bandData = await songAudioData(id)
        if (!bandData) throw new AudioDecodeError('The recording is no longer on this device.')
        const bandHeard = await decodeForAnalysis(bandData)
        if (songRef.current !== id) return
        setState((s) => ({ ...s, progress: 0.4 }))
        const found = findOffset(await onsetEnvelope(bandHeard.samples), await onsetEnvelope(heard.samples))
        const info = await saveSongAudio(id, { name: file.name, type: file.type || 'audio/mpeg', data }, Date.now(), 'backing', { offsetMs: found.offsetMs, bandHash: band.hash })
        if (songRef.current !== id) return
        setSound('backing', { data, type: info.type })
        setState((s) => ({
          ...s,
          backing: info,
          busy: null,
          settings: s.settings ? { ...s.settings, backing: true } : s.settings,
          error: found.sure ? null : 'Could not tell how this file lines up with the recording, so it plays as if both start together. Is it the same recording of the song?',
        }))
      } catch (error) {
        if (songRef.current !== id) return
        const message = error instanceof AudioDecodeError ? error.message : `The file could not be kept in this browser (${error instanceof Error ? error.message : String(error)}).`
        setState((s) => ({ ...s, busy: null, error: message }))
      }
    },
    [setSound],
  )

  /** Removes the recording, and any version without guitar with it; or only that version. */
  const remove = useCallback(
    async (part: SongAudioPart = 'band') => {
      const id = songRef.current
      if (!id) return
      await deleteSongAudio(id, part)
      if (songRef.current !== id) return
      setSound('backing', null)
      if (part === 'backing') {
        setState((s) => ({ ...s, backing: null, error: null, settings: s.settings ? { ...s.settings, backing: false } : s.settings }))
        return
      }
      setSound('band', null)
      setState({ ...initial })
    },
    [setSound],
  )

  /** Bars in playback order, as tapping goes through them. */
  const playedBars = useCallback(() => api?.tickCache?.masterBars.map((bar) => ({ tick: bar.start, bar: bar.masterBar.index })) ?? [], [api])

  /** Plays the recording from a little before a bar, to tap the first beat of each bar from there. */
  const startTapping = useCallback(
    (fromTick: number) => {
      const bars = playedBars()
      const found = syncMap()
      if (!api || bars.length === 0 || !found) return
      api.pause()
      let next = bars.findIndex((bar, i) => fromTick >= bar.tick && (i === bars.length - 1 || fromTick < bars[i + 1].tick))
      if (next < 0) next = 0
      const element = audio()
      live.current.tapping = true
      element.playbackRate = 1
      element.currentTime = Math.max(0, (found.map.recordingMs(bars[next].tick) + offset.current) / 1000 - TAP_LEAD_SEC)
      element.play().catch(() => {})
      setState((s) => ({ ...s, tapping: { next, bar: bars[next].bar, taps: [] } }))
    },
    [api, playedBars, syncMap],
  )

  const tap = useCallback(() => {
    const now = stateRef.current.tapping
    const bars = playedBars()
    if (!now || now.next >= bars.length || !api) return
    const context = audioContextOf(api)
    // What is heard left the player a little earlier than its clock says.
    const latency = (context?.outputLatency ?? 0) + (context?.baseLatency ?? 0)
    // In the full band's time, which the anchors are in.
    const ms = Math.max(0, (audio().currentTime - latency) * 1000 - offset.current)
    const taps = [...now.taps, { tick: bars[now.next].tick, ms }]
    const next = now.next + 1
    setState((s) => ({ ...s, tapping: { next, bar: bars[Math.min(next, bars.length - 1)].bar, taps } }))
    if (next >= bars.length) audio().pause()
  }, [api, playedBars])

  const stopTapping = useCallback((keep: boolean) => {
    audio().pause()
    setState((s) => {
      if (!s.tapping) return s
      const taps = s.tapping.taps
      if (!keep || taps.length === 0 || !s.settings) return { ...s, tapping: null }
      const base = s.info && s.settings.hash === s.info.hash ? s.settings.anchors : []
      return { ...s, tapping: null, settings: { ...s.settings, anchors: replaceAnchors(base, taps), source: 'tapped' } }
    })
  }, [])

  const actions = useMemo(
    () => ({
      add,
      addBacking,
      remove,
      lineUp,
      /** Plays the version without guitar, or the full band. */
      setBacking: (backing: boolean) => change({ backing }),
      setOn: (on: boolean) => change({ on }),
      setVolume: (volume: number) => change({ volume: Math.max(0, Math.min(1, volume)) }),
      setMuteTab: (muteTab: boolean) => change({ muteTab }),
      /** Makes the recording heard `ms` earlier against the tab (later when negative). */
      nudge: (ms: number) =>
        setState((s) => (s.settings ? { ...s, settings: { ...s.settings, anchors: shiftAnchors(s.settings.anchors.length > 0 ? s.settings.anchors : [{ tick: 0, ms: 0 }], ms) } } : s)),
      startTapping,
      tap,
      stopTapping,
      dismissError: () => setState((s) => ({ ...s, error: null })),
    }),
    [add, addBacking, remove, lineUp, change, startTapping, tap, stopTapping],
  )

  return { state, actions, anchors, part }
}
