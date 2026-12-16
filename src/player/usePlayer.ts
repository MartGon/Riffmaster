import * as alphaTab from '@coderline/alphatab'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { clampSpeed } from '../lib/format'
import { type CountIn, DEFAULT_RAMP, loadPrefs, MAX_VOLUME, type Ramp, savePrefs } from '../lib/prefs'
import { startOfflineStore } from '../lib/offline'
import type { SongSettings } from '../library/types'
import { snapSelectionToBars } from '../lib/loopRange'
import { listSections, type SongSection } from '../lib/sections'
import { barAtPoint } from './barAtPoint'
import { tracksByInterest } from './defaultTrack'
import { type Instrument, instrumentOf } from './instrument'
import { loadScore, numberBarsInOrder } from './pickup'
import { applySounds, cleanSounds, type TrackSounds } from './sounds'
import { type AppliedSetup, applySetup, cleanSetup, type GuitarSetup, type GuitarSetups, undoSetup, writtenOf } from './guitarSetup'
import { barStartAt, leadInStart, moveAndDraw, playbackRange } from './seek'
import { clampZoom } from './zoom'
import { anchorAt, scrollToAnchor, type ZoomAnchor } from './zoomAnchor'
import { splitTrackName } from '../lib/trackName'
import { isDark, onThemeChange } from '../lib/theme'
import { StaffCursorHandler, systemStaffBand, trimSelection } from './staffBand'
import { scoreColors } from './theme'

export interface TrackInfo {
  index: number
  /** Full track name as written in the file. */
  name: string
  /** The most specific part of the name, e.g. the instrument. */
  label: string
  /** Remaining context such as the player's name, "6 strings" or "Drums". */
  detail: string
  muted: boolean
  solo: boolean
  /** Volume as a factor, 1 being as written. */
  volume: number
  /** Open-string pitches as MIDI numbers, highest string first; empty for drums. For the player's guitar when a setup is on. */
  tuning: number[]
  /** Fret the capo sits on, 0 for none. The player's, when a setup is on. */
  capo: number
  /** The same two as written in the file. */
  writtenTuning: number[]
  writtenCapo: number
  /** Notes the player's setup put on another string, and notes it cannot play at all. */
  moved: number
  unplayable: number
  percussion: boolean
  /** The kind of instrument, for its icon. */
  instrument: Instrument
  /** The General MIDI sound the file gives the track. */
  writtenSound: number
}

export interface PlayerState {
  status: 'empty' | 'loading' | 'ready'
  /** The last song asked for could not be opened; the player still holds the one before it. */
  loadFailed: boolean
  /** Message from the last failed action, shown until dismissed or the next load. */
  error: string | null
  title: string
  artist: string
  tracks: TrackInfo[]
  activeTrack: number
  /** True once the sound set is loaded and playback can start. */
  canPlay: boolean
  /** Sound set download progress from 0 to 1. */
  soundProgress: number
  isPlaying: boolean
  /** Elapsed and total time in milliseconds, at the current playback speed. */
  currentTime: number
  endTime: number
  /** Position and length in MIDI ticks, which do not change with the speed. */
  currentTick: number
  endTick: number
  /** Tempo written in the score, in beats per minute. */
  baseTempo: number
  /** Playback speed factor, 1 being the written tempo. */
  speed: number
  isLooping: boolean
  hasLoopRange: boolean
  metronome: boolean
  /** What comes before the song: nothing, clicks, or for selected bars the bar before them. */
  countIn: CountIn
  showNotation: boolean
  /** Overall volume as a factor, 1 being full. */
  masterVolume: number
  /** Semitones the pitched tracks are shifted by in playback and practice; the tab is unchanged. */
  pitch: number
  /** The player's capo and retuned strings, by track index. */
  setups: GuitarSetups
  /** Sounds the player chose in place of the file's, by track index. */
  sounds: TrackSounds
  /** Named parts of the song, as marked in the file. */
  sections: SongSection[]
  /** Bar the playback position is in, counted from 0. */
  currentBar: number
  /** How big the tab is drawn, 1 being its usual size on this screen. */
  zoom: number
  /** Speeding up on each pass of a loop, in plain Play. */
  ramp: Ramp
}

const initialState: PlayerState = {
  status: 'empty',
  loadFailed: false,
  error: null,
  title: '',
  artist: '',
  tracks: [],
  activeTrack: 0,
  canPlay: false,
  soundProgress: 0,
  isPlaying: false,
  currentTime: 0,
  endTime: 0,
  currentTick: 0,
  endTick: 0,
  baseTempo: 120,
  speed: 1,
  isLooping: false,
  hasLoopRange: false,
  metronome: false,
  countIn: 'off',
  showNotation: false,
  masterVolume: 1,
  pitch: 0,
  setups: {},
  sounds: {},
  sections: [],
  currentBar: 0,
  zoom: 1,
  ramp: DEFAULT_RAMP,
}

/** What a setup changed in each track of a score, so it can be undone. */
const appliedSetups = new WeakMap<alphaTab.model.Score, Map<number, AppliedSetup[]>>()

function describeTrack(track: alphaTab.model.Track): TrackInfo {
  const applied = appliedSetups.get(track.score)?.get(track.index)
  const written = writtenOf(applied, track.staves[0])
  const name = track.name.trim() || `Track ${track.index + 1}`
  const { label, context } = splitTrackName(name)
  const staff = track.staves[0]
  let kind = ''
  if (staff?.isPercussion) kind = 'Drums'
  else if (staff && staff.tuning.length > 0) kind = `${staff.tuning.length} strings`
  return {
    index: track.index,
    name,
    label,
    detail: [context, kind].filter(Boolean).join(' · '),
    muted: false,
    solo: false,
    volume: 1,
    tuning: staff && !staff.isPercussion ? [...staff.tuning] : [],
    capo: staff?.capo ?? 0,
    writtenTuning: written.tuning,
    writtenCapo: written.capo,
    moved: applied?.reduce((sum, record) => sum + record.moved, 0) ?? 0,
    unplayable: applied?.reduce((sum, record) => sum + record.unplayable, 0) ?? 0,
    percussion: staff?.isPercussion ?? false,
    instrument: instrumentOf({ name, percussion: staff?.isPercussion ?? false, program: track.playbackInfo.program, tuning: written.tuning }),
    writtenSound: track.playbackInfo.program,
  }
}

/** The stored sounds that fit the song: for tracks it has, with pitches, and other than the file's own. */
function soundsFor(score: alphaTab.model.Score, stored: unknown): TrackSounds {
  const out: TrackSounds = {}
  for (const [index, program] of Object.entries(cleanSounds(stored) ?? {})) {
    const track = score.tracks[Number(index)]
    if (!track || track.staves.some((staff) => staff.isPercussion) || track.playbackInfo.program === program) continue
    out[Number(index)] = program
  }
  return out
}

/** Re-frets a track for the player's guitar, or puts it back as written. Returns the setup kept. */
function setTrackSetup(score: alphaTab.model.Score, track: alphaTab.model.Track, setup: unknown): GuitarSetup | null {
  let byTrack = appliedSetups.get(score)
  const before = byTrack?.get(track.index)
  if (before) {
    undoSetup(before)
    byTrack?.delete(track.index)
  }
  const staff = track.staves[0]
  const clean = staff && !staff.isPercussion ? cleanSetup(setup, staff.tuning.length) : null
  if (!clean) return null
  if (!byTrack) {
    byTrack = new Map()
    appliedSetups.set(score, byTrack)
  }
  byTrack.set(track.index, applySetup(track, clean))
  return clean
}

type TickLookup = NonNullable<alphaTab.AlphaTabApi['tickCache']>

/** The furthest a song can be shifted, in semitones either way. */
export const MAX_PITCH = 12

function clampPitch(pitch: number | undefined): number {
  return Number.isFinite(pitch) ? Math.max(-MAX_PITCH, Math.min(MAX_PITCH, Math.round(pitch as number))) : 0
}

/** Shifts every pitched track of the song; drums keep their sounds. */
export function applyPitch(api: alphaTab.AlphaTabApi, score: alphaTab.model.Score, pitch: number) {
  const pitched = score.tracks.filter((track) => !track.staves.some((staff) => staff.isPercussion))
  if (pitched.length > 0) api.changeTrackTranspositionPitch(pitched, pitch)
}

/** Index into the lookup's bars of the one being played at `tick`, searching outwards from `hint`. */
function lookupIndexAtTick(lookup: TickLookup, tick: number, hint: number): number {
  const bars = lookup.masterBars
  if (bars.length === 0) return -1
  let index = Math.min(Math.max(hint, 0), bars.length - 1)
  while (index > 0 && tick < bars[index].start) index--
  while (index < bars.length - 1 && tick >= bars[index].end) index++
  return index
}

/**
 * Where playback with a count-in should begin: the start of the bar the
 * position is in (but not before a selection's start), or null when it is
 * there already. Begun mid-bar, alphaTab's count-in would count on to that
 * beat: a bar of clicks plus one for each beat already gone.
 */
function countInStart(api: alphaTab.AlphaTabApi): number | null {
  const lookup = api.tickCache
  const tick = api.tickPosition
  const bar = lookup ? barStartAt(lookup, tick) : null
  if (bar === null) return null
  const start = Math.max(bar, api.playbackRange?.startTick ?? 0)
  // The player reports a position a tick or so past the one it was sent to.
  return tick - start > 4 ? start : null
}

/** A scroll handler that does not scroll, for while the tab is drawn at another size. */
const STAY_PUT = {
  [Symbol.dispose]() {},
  forceScrollTo() {},
  onBeatCursorUpdating() {},
} as unknown as NonNullable<alphaTab.AlphaTabApi['customScrollHandler']>

/**
 * Start of the bar of a clicked beat, kept inside the playback range (the
 * selection, while a run-up widens it), as alphaTab keeps its own seeks.
 */
function clickedBarStart(
  api: alphaTab.AlphaTabApi,
  beat: alphaTab.model.Beat,
  selected: { startTick: number; endTick: number } | null,
): number | null {
  const lookup = api.tickCache
  if (!lookup) return null
  const range = selected ?? api.playbackRange
  let tick =
    lookup.getMasterBarStart(beat.voice.bar.masterBar) +
    (lookup.getRelativeBeatPlaybackRange(beat)?.startTick ?? beat.playbackStart)
  // The bar before a selection plays only as its run-up.
  if (range) tick = Math.min(Math.max(tick, range.startTick), range.endTick - 1)
  const bar = barStartAt(lookup, tick)
  return bar === null ? null : Math.max(bar, range?.startTick ?? 0)
}

/** First beat of bar `first` and last beat of bar `last` of a track, to highlight those bars. */
function barsBeats(track: alphaTab.model.Track | undefined, first: number, last: number) {
  const bars = track?.staves[0]?.bars
  const start = bars?.[first]?.voices[0]?.beats[0]
  const end = bars?.[last]?.voices[0]?.beats.at(-1)
  return start && end ? { start, end } : null
}

/** First bar with a single note to play and score, or -1. */
function firstSingleNoteBar(track: alphaTab.model.Track | undefined): number {
  const bars = track?.staves[0]?.bars ?? []
  return bars.findIndex((bar) =>
    bar.voices.some((voice) =>
      voice.beats.some(
        (beat) =>
          !beat.isRest &&
          beat.graceType === 0 &&
          beat.notes.filter((note) => !note.isDead && !note.isTieDestination).length === 1,
      ),
    ),
  )
}

/** Whether a track has notes that a first go at the song can be scored on. */
function canLearnOn(track: alphaTab.model.Track): boolean {
  return !track.staves.some((staff) => staff.isPercussion) && firstSingleNoteBar(track) >= 0
}

/**
 * Forgets the beats alphaTab has highlighted. `clearPlaybackRangeHighlight`
 * only takes the drawing away and keeps the beats; both ends on one beat is
 * what alphaTab treats as nothing highlighted.
 */
function forgetHighlight(api: alphaTab.AlphaTabApi, track: alphaTab.model.Track | undefined) {
  const anyBeat = track?.staves[0]?.bars[0]?.voices[0]?.beats[0]
  if (anyBeat) api.highlightPlaybackRange(anyBeat, anyBeat)
}

/** Tick at which a bar is first played, or null if playback never reaches it. */
function firstTickOfBar(lookup: TickLookup, barIndex: number): number | null {
  for (const bar of lookup.masterBars) {
    if (bar.masterBar.index === barIndex) return bar.start
  }
  return null
}

/**
 * How a track is drawn. Tracks without strings (drums, voices, piano, as in
 * many MusicXML and Capella files) have no tablature, so they are always
 * shown in standard notation: asking alphaTab for tab only then leaves it
 * with no staff to draw, and it fails.
 */
function staveProfileFor(track: alphaTab.model.Track | undefined, showNotation: boolean) {
  if (track && !track.staves.some((staff) => staff.isStringed && !staff.isPercussion)) {
    return alphaTab.StaveProfile.Score
  }
  return showNotation ? alphaTab.StaveProfile.ScoreTab : alphaTab.StaveProfile.Tab
}

/** Phones held sideways: wide but short. */
export const SIDEWAYS = '(max-height: 500px)'

/** The 1 MB sound bank that comes with alphaTab, always present in the app. */
const SMALL_SOUND_BANK = 'soundfont/sonivox.sf3'
/** Path of the sound bank the player loads, chosen in next.config.mjs. */
const SOUND_BANK = process.env.NEXT_PUBLIC_SOUND_BANK ?? SMALL_SOUND_BANK

/**
 * How the score is laid out. Held sideways, a phone shows the tab as one
 * long line that scrolls across, at a larger size, since the height is
 * what is short; otherwise lines run down the page.
 */
function layoutFor(zoom: number) {
  if (window.matchMedia(SIDEWAYS).matches) {
    return { layoutMode: alphaTab.LayoutMode.Horizontal, scale: 1.4 * zoom }
  }
  return { layoutMode: alphaTab.LayoutMode.Page, scale: (window.innerWidth < 600 ? 0.8 : 1) * zoom }
}

/**
 * Scrolls the view to the playback position: across when the tab is one
 * long line, down otherwise. With `reset`, the other direction goes back
 * to the start (after the layout changed).
 */
function scrollToPosition(api: alphaTab.AlphaTabApi, viewport: HTMLElement, reset = false) {
  const lookup = api.tickCache
  const track = api.tracks[0]
  const found = lookup && track ? lookup.findBeat(new Set([track.index]), api.tickPosition) : null
  const box = found ? api.boundsLookup?.findBeat(found.beat)?.visualBounds : null
  if (reset) viewport.scrollTo({ left: 0, top: 0 })
  if (!box) return
  if (api.settings.display.layoutMode === alphaTab.LayoutMode.Horizontal) {
    viewport.scrollTo({ left: Math.max(0, box.x - 40), top: reset ? 0 : viewport.scrollTop })
  } else {
    viewport.scrollTo({ left: reset ? 0 : viewport.scrollLeft, top: Math.max(0, box.y - 40) })
  }
}

/** The audio context alphaTab plays through, if it has one yet. */
export function audioContextOf(api: alphaTab.AlphaTabApi): AudioContext | null {
  try {
    const output = api.player?.output as { context?: AudioContext | null } | undefined
    return output?.context ?? null
  } catch {
    return null
  }
}

const preparedContexts = new WeakSet<BaseAudioContext>()

/**
 * Gets the audio worklet ready for alphaTab's code. Next.js ends each script
 * file of the app with `_N_E = ...`, which also runs when alphaTab loads its
 * files into the worklet. There `_N_E` was never declared, and worklet code
 * is strict, so that line throws. Chromium registers alphaTab's processor
 * anyway; Safari's engine (every browser on an iPhone) does not, and Play
 * then does nothing ("Can't find variable: _N_E"). Declaring it first, in a
 * module of its own, makes the line harmless. Worklet modules share one
 * global scope, so it only has to be added once per audio context, before
 * the first Play.
 */
function prepareWorkletScope(api: alphaTab.AlphaTabApi): void {
  const context = audioContextOf(api)
  if (!context?.audioWorklet || preparedContexts.has(context)) return
  preparedContexts.add(context)
  const url = URL.createObjectURL(new Blob(['globalThis._N_E = globalThis._N_E;'], { type: 'text/javascript' }))
  // Should it fail, alphaTab's own attempt reports it, and Play is retried.
  context.audioWorklet
    .addModule(url)
    .catch(() => {})
    .finally(() => URL.revokeObjectURL(url))
}

let loggerHooked = false

/** Called when alphaTab could not set up the audio worklet that plays the song. */
const workletFailureListeners = new Set<() => void>()

/**
 * Watches alphaTab's log for a failed audio worklet, which alphaTab itself
 * only writes to the console, and reports it to the player.
 */
function hookAlphaTabLogger(): void {
  if (loggerHooked) return
  loggerHooked = true
  const previous = alphaTab.Logger.log
  alphaTab.Logger.log = {
    debug: (category, msg, ...details) => previous.debug(category, msg, ...details),
    info: (category, msg, ...details) => previous.info(category, msg, ...details),
    warning: (category, msg, ...details) => previous.warning(category, msg, ...details),
    error: (category, msg, ...details) => {
      previous.error(category, msg, ...details)
      if (category === 'WebAudio' && msg.startsWith('Audio Worklet operation failed')) {
        for (const listener of workletFailureListeners) listener()
      }
    },
  }
}

/**
 * Wakes the audio up. iOS suspends or interrupts it when the page goes to
 * the background, the screen locks, or the audio mode changes (the
 * microphone opening and closing); it can only be resumed from a tap.
 * Returns whether it was asleep.
 */
function wakeAudio(api: alphaTab.AlphaTabApi): boolean {
  const context = audioContextOf(api)
  if (!context || context.state === 'running' || context.state === 'closed') return false
  void context.resume().catch(() => {})
  return true
}

/**
 * Owns the alphaTab instance: renders the score into `scoreRef`, scrolls
 * `viewportRef` to follow playback, and exposes player state and actions.
 */
export function usePlayer() {
  const scoreRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const apiRef = useRef<alphaTab.AlphaTabApi | null>(null)
  /** Set while Play waits for the jump back to the bar's start before playing. */
  const startingPlay = useRef(false)
  /** Whether a count-in is under way, during which moving the position would cancel the song. */
  const countingInNow = useRef(false)
  /** Set while a count-in is being started over; a press of Play or Stop meanwhile calls it off. */
  const recounting = useRef(false)
  /** Set while Play starts a count-in over: it counts in even partway through selected bars. */
  const countAnyway = useRef(false)
  /** A take, listening back or the editor owns the player; a click on the tab only moves it. */
  const othersPlaying = useRef(false)
  /** Passes of the loop since Play, or since the ramp last sped up. */
  const rampPasses = useRef(0)
  /** The selection, while playback is widened to run up to it from the bar before. */
  const leadIn = useRef<{ startTick: number; endTick: number } | null>(null)
  /** The count-in's volume while a run-up starts without its clicks; put back once it plays. */
  const clicksHeld = useRef<number | null>(null)
  const restoreClicks = useCallback(() => {
    const volume = clicksHeld.current
    clicksHeld.current = null
    if (volume !== null && apiRef.current) apiRef.current.countInVolume = volume
  }, [])
  /** What the range goes back to while a practice take has widened it. */
  const heldRange = useRef<{ range: { startTick: number; endTick: number } | null } | null>(null)
  /** Puts the playback range back on the selection, keeping a position inside it. */
  const releaseLeadIn = useCallback(() => {
    const selected = leadIn.current
    const api = apiRef.current
    leadIn.current = null
    restoreClicks()
    if (!selected || !api) return
    const tick = api.tickPosition
    api.playbackRange = playbackRange(selected)
    // Set either way: the position alphaTab shows does not follow a new range by itself.
    api.tickPosition = tick > selected.startTick && tick < selected.endTick ? tick : selected.startTick
  }, [restoreClicks])
  // Settings of the song being loaded, applied once its score arrives.
  const pendingSettings = useRef<SongSettings | null>(null)
  /** Every track silent, as while a recording of the song plays; the tracks' own mute is kept for afterwards. */
  const instrumentsMuted = useRef(false)
  /** Sounds chosen in place of the file's; they are put into the song's MIDI data each time it is made. */
  const soundsRef = useRef<TrackSounds>({})
  /** Makes the song's MIDI data again for a changed sound, keeping position, selection and the mixer. */
  const reloadSoundsRef = useRef<(() => void) | null>(null)
  /** Bars of the current selection, so it can be drawn again on another track. */
  const selectedBars = useRef<{ first: number; last: number } | null>(null)
  /** Position and looping to keep when an edited version of the song replaces it. */
  const keepAfterEdit = useRef<{
    tick: number
    isLooping: boolean
    selection: { first: number; last: number } | null
  } | null>(null)
  /**
   * A selection to put back after an edit. It can only be drawn once the
   * edited song has been laid out, and applied once its MIDI exists.
   */
  const restoreSelection = useRef<{ first: number; last: number; drawn: boolean; midi: boolean } | null>(null)
  /**
   * Bars to loop as soon as the song being loaded can show and play them.
   * `score` is set once that song has arrived, so a drawing of the song before it does not count.
   */
  const loopAfterLoad = useRef<{
    first: number
    last: number
    /** Starts at the first bar with notes to play, on a track that has some, instead of at `first`. */
    firstPlayed?: boolean
    score: alphaTab.model.Score | null
    drawn: boolean
    midi: boolean
  } | null>(null)
  const [api, setApi] = useState<alphaTab.AlphaTabApi | null>(null)
  const [state, setState] = useState<PlayerState>(() => ({ ...initialState, ...loadPrefs() }))
  /**
   * Choosing bars by tapping, for touch screens where dragging scrolls:
   * null when off, otherwise the first bar tapped so far (or null).
   */
  const [picking, setPicking] = useState<{ first: number | null } | null>(null)
  const pickingRef = useRef(picking)
  const actionsRef = useRef<{
    selectBars: (first: number, last: number, loop: boolean) => void
    playPause: () => void
    countInFrom: (tick: number) => void
    setSpeed: (speed: number) => void
  } | null>(null)
  useEffect(() => {
    pickingRef.current = picking
  })

  // While picking, a tap on the tab chooses a bar. alphaTab does not get
  // the tap: on its own it would move the position and drop the selection.
  // Dragging still scrolls, since nothing stops the browser's own handling.
  // A touch delivers mouse events after the finger lifts, so taps are kept
  // from alphaTab a little longer than the picking itself lasts.
  useEffect(() => {
    const element = scoreRef.current
    const host = element?.parentElement
    if (!element || !host) return
    let down: { x: number; y: number } | null = null
    let swallowUntil = 0
    const active = () => pickingRef.current !== null || performance.now() < swallowUntil
    const swallow = (event: Event) => {
      if (active()) event.stopPropagation()
    }
    const onDown = (event: PointerEvent) => {
      if (!active()) return
      event.stopPropagation()
      down = { x: event.clientX, y: event.clientY }
    }
    const onUp = (event: PointerEvent) => {
      if (!active()) return
      event.stopPropagation()
      const current = pickingRef.current
      const api = apiRef.current
      // A drag is a scroll, not a tap.
      if (!current || !api || !down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 10) return
      down = null
      const rect = element.getBoundingClientRect()
      const bar = barAtPoint(api, event.clientX - rect.left, event.clientY - rect.top)
      if (bar === null) return
      swallowUntil = performance.now() + 600
      if (current.first === null) {
        pickingRef.current = { first: bar }
        setPicking({ first: bar })
        actionsRef.current?.selectBars(bar, bar, false)
      } else {
        pickingRef.current = null
        setPicking(null)
        actionsRef.current?.selectBars(Math.min(current.first, bar), Math.max(current.first, bar), false)
      }
    }
    const blocked = ['pointermove', 'mousedown', 'mousemove', 'mouseup', 'click'] as const
    host.addEventListener('pointerdown', onDown, true)
    host.addEventListener('pointerup', onUp, true)
    for (const type of blocked) host.addEventListener(type, swallow, true)
    return () => {
      host.removeEventListener('pointerdown', onDown, true)
      host.removeEventListener('pointerup', onUp, true)
      for (const type of blocked) host.removeEventListener(type, swallow, true)
    }
  }, [])

  const stateRef = useRef(state)
  useEffect(() => {
    stateRef.current = state
  })

  useEffect(() => {
    const element = scoreRef.current
    const viewport = viewportRef.current
    if (!element || !viewport) return

    const base = '/'
    const prefs = loadPrefs()
    hookAlphaTabLogger()
    const api = new alphaTab.AlphaTabApi(element, {
      // Note positions are needed to draw practice marks next to the notes.
      core: { fontDirectory: `${base}font/`, includeNoteBounds: true },
      display: {
        ...layoutFor(prefs.zoom),
        staveProfile: prefs.showNotation
          ? alphaTab.StaveProfile.ScoreTab
          : alphaTab.StaveProfile.Tab,
        resources: scoreColors(isDark()),
      },
      player: {
        playerMode: alphaTab.PlayerMode.EnabledSynthesizer,
        soundFont: `${base}${SOUND_BANK}`,
        scrollElement: viewport,
        scrollOffsetY: -24,
        enableCursor: true,
        enablePlaybackRangeSelection: true,
      },
    })
    // Cursors as tall as the staves, not as the tempo and markers above them.
    // It also keeps the cursor still through a count-in.
    const cursorHandler = new StaffCursorHandler(() => countingInNow.current)
    api.customCursorHandler = cursorHandler
    prepareWorkletScope(api)
    apiRef.current = api
    setApi(api)
    api.metronomeVolume = prefs.metronome ? 1 : 0
    api.countInVolume = prefs.countIn === 'off' ? 0 : 1
    api.masterVolume = prefs.masterVolume
    const patch = (partial: Partial<PlayerState>) => setState((s) => ({ ...s, ...partial }))

    // The larger sound bank is a 32 MB download, which can fail: seen on a
    // first visit to the built app, where the page and the offline cache
    // fetch it at the same time. It is tried once more under another
    // address, then the small bank that comes with alphaTab is used.
    let soundFailures = 0
    let soundRetry = 0
    api.player?.soundFontLoadFailed.on(() => {
      soundFailures++
      const bank = soundFailures === 1 ? `${SOUND_BANK}?retry=1` : SMALL_SOUND_BANK
      if (soundFailures > 2 || (soundFailures === 2 && SOUND_BANK === SMALL_SOUND_BANK)) {
        patch({ error: 'The instrument sounds could not be loaded, so nothing can be played. Reload the page to try again.' })
        startOfflineStore()
        return
      }
      soundRetry = window.setTimeout(() => api.loadSoundFontFromUrl(`${base}${bank}`, false), 1500)
    })

    api.error.on((error) => {
      // A failed sound download is handled above.
      if (error instanceof alphaTab.FileLoadError) return
      // A failed load leaves the previous score (if any) in place. alphaTab
      // logs the technical detail to the console.
      loopAfterLoad.current = null
      setState((s) => ({
        ...s,
        status: api.score ? 'ready' : 'empty',
        loadFailed: s.loadFailed || s.status === 'loading',
        error:
          s.status === 'loading'
            ? 'This file could not be opened. It may be damaged or in a format that is not supported.'
            : error.message || 'Something went wrong.',
      }))
    })

    api.scoreLoaded.on((score) => {
      numberBarsInOrder(score)
      if (loopAfterLoad.current) loopAfterLoad.current.score = score
      const settings = pendingSettings.current
      const speed = clampSpeed(settings?.speed ?? 1)
      const pitch = clampPitch(settings?.pitch)
      const kept = keepAfterEdit.current
      api.playbackSpeed = speed
      api.isLooping = kept?.isLooping ?? false
      const wanted = settings?.trackIndex ?? null
      let first =
        wanted !== null && score.tracks.some((track) => track.index === wanted)
          ? wanted
          : (tracksByInterest(score)[0]?.index ?? 0)
      if (loopAfterLoad.current?.firstPlayed && !canLearnOn(score.tracks[first])) {
        first = tracksByInterest(score).find(canLearnOn)?.index ?? first
      }
      const firstTrack = score.tracks.find((track) => track.index === first)
      // Before anything is drawn, the tab is re-fretted for the player's guitar.
      const setups: GuitarSetups = {}
      for (const track of score.tracks) {
        const kept = setTrackSetup(score, track, settings?.setups?.[track.index])
        if (kept) setups[track.index] = kept
      }
      // A selection belongs to the song it was made in. alphaTab keeps both
      // the section to play and the highlighted beats across a load, so
      // they are dropped here (see `showTrack` for the highlight).
      selectedBars.current = null
      api.playbackRange = null
      forgetHighlight(api, firstTrack)
      const profile = staveProfileFor(firstTrack, loadPrefs().showNotation)
      if (api.settings.display.staveProfile !== profile) {
        api.settings.display.staveProfile = profile
        api.updateSettings()
      }
      if (firstTrack && api.tracks[0] !== firstTrack) api.renderTracks([firstTrack])
      const muted = new Set(settings?.mutedTracks ?? [])
      const solo = new Set(settings?.soloTracks ?? [])
      const sounds = soundsFor(score, settings?.sounds)
      soundsRef.current = sounds
      // A changed sound's reload does not carry over to another song.
      soundReload = null
      patch({
        status: 'ready',
        loadFailed: false,
        error: null,
        title: score.title || 'Untitled',
        artist: score.artist,
        tracks: score.tracks.map((track) => ({
          ...describeTrack(track),
          muted: muted.has(track.index),
          solo: solo.has(track.index),
          volume: settings?.volumes?.[track.index] ?? 1,
        })),
        activeTrack: first,
        baseTempo: score.tempo,
        speed,
        pitch,
        setups,
        sounds,
        isLooping: kept?.isLooping ?? false,
        hasLoopRange: false,
        isPlaying: false,
        currentTime: 0,
        endTime: 0,
        currentTick: kept?.tick ?? 0,
        endTick: 0,
        sections: listSections(score.masterBars),
        currentBar: 0,
      })
    })

    /** Selects the remembered bars of an edited song again, once it is drawn and playable. */
    const putBackSelection = () => {
      const wanted = restoreSelection.current
      if (!wanted?.drawn || !wanted.midi) return
      restoreSelection.current = null
      const count = api.tracks[0]?.staves[0]?.bars.length ?? 0
      const first = Math.min(wanted.first, count - 1)
      const last = Math.min(wanted.last, count - 1)
      const beats = barsBeats(api.tracks[0], first, last)
      if (!beats) return
      try {
        selectedBars.current = { first, last }
        // Applying a range moves the position to its start; keep where it was.
        const tick = api.tickPosition
        api.highlightPlaybackRange(beats.start, beats.end)
        api.applyPlaybackRangeFromHighlight()
        const range = api.playbackRange
        if (range && tick >= range.startTick && tick <= range.endTick) api.tickPosition = tick
      } catch (error) {
        // Losing the selection is better than breaking the player.
        console.warn('The selection could not be put back after an edit', error)
      }
    }
    /** Loops the bars asked for when the song was loaded, once it is drawn and playable. */
    const applyLoopAfterLoad = () => {
      const wanted = loopAfterLoad.current
      if (!wanted?.drawn || !wanted.midi) return
      loopAfterLoad.current = null
      const count = api.tracks[0]?.staves[0]?.bars.length ?? 0
      if (count === 0) return
      // The song may have been edited to fewer bars since the plan was made.
      const from = wanted.firstPlayed ? Math.max(0, firstSingleNoteBar(api.tracks[0])) : wanted.first
      const first = Math.min(from, count - 1)
      actionsRef.current?.selectBars(first, Math.min(first + wanted.last - wanted.first, count - 1), true)
      if (viewportRef.current) scrollToPosition(api, viewportRef.current)
    }
    const onDrawn = () => {
      if (loopAfterLoad.current?.score && loopAfterLoad.current.score === api.score) {
        loopAfterLoad.current.drawn = true
        applyLoopAfterLoad()
      }
      if (!restoreSelection.current) return
      restoreSelection.current.drawn = true
      putBackSelection()
    }
    api.postRenderFinished.on(onDrawn)

    /** Reloads of the song's MIDI data made only to leave a count-in; they change nothing else. */
    let quietMidiLoads = 0
    // The sounds the player chose go into the MIDI data before the
    // synthesizer gets it, which loads the instruments it names.
    api.midiLoad.on((midi) => {
      if (api.score) applySounds(midi, api.score, soundsRef.current)
    })
    /** What to put back once the song's MIDI data is made again with a changed sound. */
    let soundReload: { tick: number; range: { startTick: number; endTick: number } | null; playing: boolean } | null = null
    reloadSoundsRef.current = () => {
      if (!api.score || rebuilt) return
      // A reload sent while one is under way puts back what was there before the first.
      if (!soundReload) {
        const range = api.playbackRange
        soundReload = {
          tick: api.tickPosition,
          range: range ? { startTick: range.startTick, endTick: range.endTick } : null,
          playing: api.playerState === alphaTab.synth.PlayerState.Playing,
        }
      }
      if (soundReload.playing) api.pause()
      api.loadMidiForScore()
    }
    // Mute and solo live in the synthesizer, which is ready for the new
    // song once its MIDI data has been generated.
    api.midiLoaded.on(() => {
      if (quietMidiLoads > 0) {
        quietMidiLoads--
        return
      }
      const settings = pendingSettings.current
      const score = api.score
      const kept = keepAfterEdit.current
      keepAfterEdit.current = null
      if (kept && api.tickCache) {
        api.tickPosition = Math.min(kept.tick, api.tickCache.masterBars.at(-1)?.end ?? 0)
        if (restoreSelection.current) {
          restoreSelection.current.midi = true
          putBackSelection()
        }
      }
      if (!score) return
      if (soundReload && !rebuilt) {
        const back = soundReload
        soundReload = null
        const tracks = stateRef.current.tracks
        const info = (index: number) => tracks.find((t) => t.index === index)
        applyMixer(
          score,
          (index) => info(index)?.muted ?? false,
          (index) => info(index)?.solo ?? false,
          (index) => info(index)?.volume ?? 1,
          stateRef.current.pitch,
        )
        if (back.range) api.playbackRange = playbackRange(back.range)
        api.tickPosition = back.tick
        if (back.playing) api.play()
        return
      }
      if (rebuilt) {
        if (!rebuilt.sounds) return
        const back = rebuilt
        rebuilt = null
        const tracks = stateRef.current.tracks
        const info = (index: number) => tracks.find((t) => t.index === index)
        applyMixer(
          score,
          (index) => info(index)?.muted ?? false,
          (index) => info(index)?.solo ?? false,
          (index) => info(index)?.volume ?? 1,
          stateRef.current.pitch,
        )
        if (back.range) api.playbackRange = playbackRange(back.range)
        api.tickPosition = back.tick
        return
      }
      applyMixer(
        score,
        (index) => settings?.mutedTracks?.includes(index) ?? false,
        (index) => settings?.soloTracks?.includes(index) ?? false,
        (index) => settings?.volumes?.[index] ?? 1,
        clampPitch(settings?.pitch),
      )
      if (loopAfterLoad.current?.score === score) {
        loopAfterLoad.current.midi = true
        applyLoopAfterLoad()
      }
    })
    /**
     * Sets every track's mute, solo, volume and pitch shift in the
     * synthesizer. It keeps them by channel across loads: a track soloed in the last song would
     * leave this one silent, its tracks being on other channels, and an old
     * volume would linger. So they are cleared first, and every track's
     * volume is set, including those at 100%.
     */
    function applyMixer(
      score: alphaTab.model.Score,
      muted: (index: number) => boolean,
      solo: (index: number) => boolean,
      volume: (index: number) => number,
      pitch: number,
    ) {
      api.player?.resetChannelStates()
      const mutedTracks = score.tracks.filter((t) => muted(t.index))
      const soloTracks = score.tracks.filter((t) => solo(t.index))
      if (mutedTracks.length > 0) api.changeTrackMute(mutedTracks, true)
      if (soloTracks.length > 0) api.changeTrackSolo(soloTracks, true)
      if (instrumentsMuted.current) api.changeTrackMute(score.tracks, true)
      for (const track of score.tracks) api.changeTrackVolume([track], volume(track.index))
      if (pitch !== 0) applyPitch(api, score, pitch)
    }

    // Should alphaTab still fail to set up its audio worklet (see
    // prepareWorkletScope for the known cause), playback is started again a
    // few times, then the player says it could not start.
    let workletRetries = 0
    const retryAfterWorkletFailure = () => {
      if (workletRetries >= 3) {
        workletRetries = 0
        rebuildAudio()
        return
      }
      workletRetries++
      window.setTimeout(() => {
        if (api.playerState !== alphaTab.synth.PlayerState.Playing) return
        api.pause()
        api.play()
      }, 100 * workletRetries)
    }
    workletFailureListeners.add(retryAfterWorkletFailure)

    api.soundFontLoad.on((progress) => {
      patch({ soundProgress: progress.total > 0 ? progress.loaded / progress.total : 0 })
    })
    api.playerReady.on(() => {
      prepareWorkletScope(api)
      watchOutput()
      patch({ canPlay: true, soundProgress: 1 })
      startOfflineStore()
    })
    // Should the sounds never arrive, the rest of the app is still stored.
    const offlineTimer = window.setTimeout(startOfflineStore, 60000)
    // Sound actually rendered, as reported by alphaTab's audio output. A
    // count-in renders sound too, though the position does not move.
    let lastSound = 0
    let watchedOutput: unknown = null
    const watchOutput = () => {
      const output = api.player?.output
      if (!output || output === watchedOutput) return
      watchedOutput = output
      output.samplesPlayed.on(() => {
        lastSound = performance.now()
        workletRetries = 0
      })
    }

    // Playing without any sound being rendered has two causes on iOS. The
    // system may have suspended the audio (the screen locked, another app
    // played): then playback is paused, and the next tap on Play wakes it.
    // Or the audio runs but alphaTab's output is stuck, waiting for a step
    // that never finishes; every later Play would queue behind it. Then the
    // output is built anew, which needs no reload of the page.
    let stallTimer = 0
    const watchStall = () => {
      window.clearInterval(stallTimer)
      watchOutput()
      const started = performance.now()
      stallTimer = window.setInterval(() => {
        if (api.playerState !== alphaTab.synth.PlayerState.Playing) {
          window.clearInterval(stallTimer)
          return
        }
        if (performance.now() - Math.max(lastSound, started) < 3000) return
        window.clearInterval(stallTimer)
        if (audioContextOf(api)?.state === 'running') {
          rebuildAudio()
          return
        }
        api.pause()
        patch({ error: 'Playback stopped because the phone paused the sound. Press Play to go on.' })
      }, 500)
    }

    /** What to put back once a rebuilt output has the song again. */
    let rebuilt: {
      tick: number
      range: { startTick: number; endTick: number } | null
      /** Whether the sounds are in the new output; the song is loaded again after them. */
      sounds: boolean
    } | null = null
    /**
     * Throws away alphaTab's audio output and makes a new one: a new audio
     * context, the sounds and the song loaded into it again. Position,
     * selection and the mixer are kept.
     */
    function rebuildAudio() {
      if (rebuilt) return
      soundReload = null
      window.clearInterval(stallTimer)
      releaseLeadIn()
      // A take's own wider range ends with the take, so it is not the one to put back.
      const held = heldRange.current
      const range = held ? held.range : api.playbackRange
      const atTick = api.tickPosition
      rebuilt = {
        tick: held?.range && (atTick < held.range.startTick || atTick >= held.range.endTick) ? held.range.startTick : atTick,
        range: range ? { startTick: range.startTick, endTick: range.endTick } : null,
        sounds: false,
      }
      // Destroying the old output stops its wait and closes its audio context.
      watchedOutput = null
      // A reload sent to the old player is never reported now.
      quietMidiLoads = 0
      api.settings.player.playerMode = alphaTab.PlayerMode.Disabled
      api.updateSettings()
      api.settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer
      api.updateSettings()
      patch({
        isPlaying: false,
        canPlay: false,
        soundProgress: 0,
        error: 'The sound had stopped working and has been set up again. Press Play to go on.',
      })
    }
    // A new output loads the song before the sounds, and the song's
    // instruments are only taken from the sounds as the song loads: without
    // loading it again, it would play in silence.
    api.soundFontLoaded.on(() => {
      if (!rebuilt || rebuilt.sounds) return
      rebuilt.sounds = true
      api.loadMidiForScore()
    })
    // alphaTab only goes from a count-in to the song when the count-in has
    // played to its end. Stopped during one, it stays on the count-in: the
    // next count-in then has the wrong number of clicks, and the position
    // (and with it the cursor) is not reported while it thinks it is still
    // counting in. Loading the song's MIDI data again puts it back on the
    // song; mute, solo and volumes stay as they are in the synthesizer.
    let countingIn = false
    const leaveCountIn = () => {
      const tick = api.tickPosition
      const range = api.playbackRange
      const kept = range ? playbackRange(range) : null
      quietMidiLoads++
      api.loadMidiForScore()
      // Loading goes back to the start; these follow it to the synthesizer in order.
      if (kept) api.playbackRange = kept
      api.tickPosition = tick
    }
    api.playerStateChanged.on((args) => {
      const playing = args.state === alphaTab.synth.PlayerState.Playing
      if (playing) {
        if (!stateRef.current.isPlaying) rampPasses.current = 0
        countingIn = api.countInVolume > 0
        countingInNow.current = countingIn
        // A run-up started without clicks; the next Play without one counts in again.
        restoreClicks()
        watchStall()
      } else {
        window.clearInterval(stallTimer)
        releaseLeadIn()
        if (countingIn && !rebuilt) leaveCountIn()
        countingIn = false
        countingInNow.current = false
        cursorHandler.forget()
      }
      patch({ isPlaying: playing })
    })
    api.playerPositionChanged.on((args) => {
      if (!args.isSeek) {
        countingIn = false
        countingInNow.current = false
        // The song is under way: a cursor held through the count-in sets off.
        cursorHandler.release()
      }
    })
    // Coming back to the page is a good moment to wake the audio; iOS may
    // still insist on a tap, which Play then provides.
    const onVisible = () => {
      if (document.visibilityState === 'visible') wakeAudio(api)
    }
    document.addEventListener('visibilitychange', onVisible)
    let barHint = 0
    api.playerPositionChanged.on((args) => {
      // alphaTab occasionally plays on past the end of a looped selection
      // (seen on the first playback after a song opens); then it is sent back.
      const range = api.playbackRange
      if (api.isLooping && range && args.currentTick > range.endTick + 480 && !args.isSeek) {
        api.tickPosition = range.startTick
        return
      }
      const lookup = api.tickCache
      const found = lookup ? lookupIndexAtTick(lookup, args.currentTick, barHint) : -1
      if (found >= 0) barHint = found
      const bar = found >= 0 ? lookup!.masterBars[found].masterBar.index : null
      setState((s) => ({
        ...s,
        currentTime: args.currentTime,
        endTime: args.endTime,
        currentTick: args.currentTick,
        endTick: args.endTick,
        currentBar: bar ?? s.currentBar,
      }))
    })
    // Speeding up on each pass of a loop, as asked for; a take or the speed trainer sets its own speed.
    api.playerFinished.on(() => {
      const { ramp, speed } = stateRef.current
      if (!ramp.on || !api.isLooping || othersPlaying.current || speed >= ramp.upTo - 0.001) return
      rampPasses.current++
      if (rampPasses.current < ramp.every) return
      rampPasses.current = 0
      actionsRef.current?.setSpeed(Math.min(ramp.upTo, speed + ramp.step))
    })
    api.playbackRangeChanged.on((args) => {
      if (args.playbackRange === null) {
        selectedBars.current = null
        leadIn.current = null
      }
      patch({ hasLoopRange: args.playbackRange !== null })
    })

    // Dragging over the tab selects beats; once the drag ends, widen the
    // selection to whole bars so loops start and end on bar lines.
    let highlight: alphaTab.PlaybackHighlightChangeEventArgs | null = null
    let snapping = false
    api.playbackRangeHighlightChanged.on((args) => {
      trimSelection(api, element, args.highlightBlocks)
      if (!snapping) highlight = args
    })
    // A click on the tab while the song plays with a count-in starts it again
    // from the bar clicked, counted in again. alphaTab is kept from moving
    // there itself, which would play on from the beat clicked for a moment.
    let countClick = false
    api.beatMouseDown.on(() => {
      countClick =
        api.playerState === alphaTab.synth.PlayerState.Playing &&
        stateRef.current.countIn !== 'off' &&
        !othersPlaying.current
      api.settings.player.enableSeekToClick = !countClick
    })
    api.beatMouseUp.on((beat) => {
      const selection = highlight
      highlight = null
      const counting = countClick
      countClick = false
      api.settings.player.enableSeekToClick = true
      const dragged = selection?.startBeat && selection.endBeat && selection.startBeat !== selection.endBeat
      if (!dragged || !selection.startBeat || !selection.endBeat) {
        const tick = beat && counting ? clickedBarStart(api, beat, leadIn.current) : null
        if (tick !== null) actionsRef.current?.countInFrom(tick)
        return
      }
      const { start, end } = snapSelectionToBars(selection.startBeat, selection.endBeat)
      selectedBars.current = { first: start.voice.bar.index, last: end.voice.bar.index }
      leadIn.current = null
      // Deferred so alphaTab finishes its own mouse-up handling first.
      window.setTimeout(() => {
        if (apiRef.current !== api) return
        snapping = true
        api.highlightPlaybackRange(start, end)
        api.applyPlaybackRangeFromHighlight()
        snapping = false
      }, 0)
    })

    // Re-colour the score when the theme changes.
    const stopThemeWatch = onThemeChange(() => {
      api.settings.fillFromJson({ display: { resources: scoreColors(isDark()) } })
      api.updateSettings()
      if (api.score) api.render()
    })

    // Turning the phone changes the layout.
    const sideways = window.matchMedia(SIDEWAYS)
    // The old scroll position means nothing in the new layout, so once it
    // is drawn the view goes to the playback position.
    const showPosition = () => {
      api.postRenderFinished.off(showPosition)
      scrollToPosition(api, viewport, true)
    }
    const onTurn = () => {
      const layout = layoutFor(stateRef.current.zoom)
      api.settings.display.layoutMode = layout.layoutMode
      api.settings.display.scale = layout.scale
      api.updateSettings()
      if (!api.score) return
      api.postRenderFinished.off(showPosition)
      api.postRenderFinished.on(showPosition)
      api.render()
    }
    sideways.addEventListener('change', onTurn)

    // Held sideways the tab is one line, so it only scrolls across, with its
    // staves in the middle of the height. What alphaTab draws above and below
    // them (tempo, section names, dynamics) may be cut off. Up and down stays
    // possible only when the staves themselves are taller than the screen
    // (with standard notation, say).
    const wrap = element.parentElement
    const checkFit = () => {
      const system = api.boundsLookup?.staffSystems[0]
      const band = sideways.matches && system ? systemStaffBand(system) : null
      const tall = band !== null && band.h > viewport.clientHeight
      viewport.classList.toggle('scroll-tall', tall)
      if (!wrap) return
      // The score's top within the wrap, which moves with it.
      const centred = band && !tall ? viewport.clientHeight / 2 - element.offsetTop - (band.y + band.h / 2) : null
      wrap.style.marginTop = centred === null ? '' : `${Math.round(centred)}px`
    }
    api.postRenderFinished.on(checkFit)
    const resized = new ResizeObserver(checkFit)
    resized.observe(viewport)
    sideways.addEventListener('change', checkFit)

    return () => {
      stopThemeWatch()
      document.removeEventListener('visibilitychange', onVisible)
      window.clearInterval(stallTimer)
      window.clearTimeout(soundRetry)
      window.clearTimeout(offlineTimer)
      sideways.removeEventListener('change', onTurn)
      sideways.removeEventListener('change', checkFit)
      api.postRenderFinished.off(checkFit)
      resized.disconnect()
      workletFailureListeners.delete(retryAfterWorkletFailure)
      api.postRenderFinished.off(showPosition)
      apiRef.current = null
      setApi(null)
      api.destroy()
      setState({ ...initialState, ...loadPrefs() })
    }
  }, [releaseLeadIn, restoreClicks])

  /** Loads a tab file's bytes and applies the song's remembered settings, optionally looping some bars once it is ready. */
  const load = useCallback((data: ArrayBuffer, settings: SongSettings, loopBars?: { first: number; last: number; firstPlayed?: boolean } | null) => {
    const api = apiRef.current
    if (!api) return
    api.stop()
    keepAfterEdit.current = null
    restoreSelection.current = null
    leadIn.current = null
    heldRange.current = null
    loopAfterLoad.current = loopBars ? { ...loopBars, score: null, drawn: false, midi: false } : null
    // A new song starts without a half-made choice of bars.
    setPicking(null)
    pendingSettings.current = settings
    setState((s) => ({ ...s, status: 'loading', loadFailed: false, error: null }))
    const bytes = new Uint8Array(data)
    let score: alphaTab.model.Score
    try {
      score = loadScore(bytes, api.settings)
    } catch {
      // alphaTab reads the file again and reports why it could not.
      api.load(bytes, [0])
      return
    }
    api.load(score, [0])
  }, [])

  const actions = useMemo(() => {
    const withApi = (run: (api: alphaTab.AlphaTabApi) => void) => {
      const api = apiRef.current
      if (api) run(api)
    }
    const findTrack = (api: alphaTab.AlphaTabApi, index: number) =>
      api.score?.tracks.find((track) => track.index === index)
    const patchTrack = (index: number, partial: Partial<TrackInfo>) =>
      setState((s) => ({
        ...s,
        tracks: s.tracks.map((t) => (t.index === index ? { ...t, ...partial } : t)),
      }))

    /**
     * Starts playing selected bars from the bar before them, when that is
     * asked for. The range is only widened while playing, so everything else
     * goes on seeing the selection. Returns whether it took over the Play.
     */
    const startLeadIn = (api: alphaTab.AlphaTabApi): boolean => {
      const range = api.playbackRange
      const lookup = api.tickCache
      if (stateRef.current.countIn !== 'bar' || !range || !lookup || leadIn.current) return false
      const first = leadInStart(lookup, range.startTick)
      if (first === null) return false
      const selected = { startTick: range.startTick, endTick: range.endTick }
      const tick = api.tickPosition
      // Resumed partway through the selection it goes on from there. The bar before takes the place of the clicks.
      const inside = tick > selected.startTick + 4 && tick < selected.endTick
      // Started over there (a click on a bar while playing), it is counted in with clicks.
      if (inside && countAnyway.current) return false
      if (startingPlay.current) return true
      startingPlay.current = true
      const from = inside ? tick : first
      leadIn.current = selected
      clicksHeld.current = api.countInVolume
      api.countInVolume = 0
      api.playbackRange = playbackRange({ startTick: first, endTick: selected.endTick })
      setState((s) => ({ ...s, currentTick: from }))
      void moveAndDraw(api, from).then(() => {
        startingPlay.current = false
        if (apiRef.current === api && leadIn.current === selected) api.play()
      })
      return true
    }

    /** Whether moving the position while playing should count in again, as a click on a bar does. */
    const countsInOnMove = (api: alphaTab.AlphaTabApi) =>
      api.playerState === alphaTab.synth.PlayerState.Playing && stateRef.current.countIn !== 'off' && !othersPlaying.current

    /**
     * Moves the position during a count-in: stopped, moved, and started
     * again, with a new count-in. Moved while counting, the song never starts.
     */
    const recount = (api: alphaTab.AlphaTabApi, tick: number) => {
      if (startingPlay.current) return
      startingPlay.current = true
      recounting.current = true
      setState((s) => ({ ...s, currentTick: tick }))
      void moveAndDraw(api, tick).then(() => {
        startingPlay.current = false
        const goOn = recounting.current
        recounting.current = false
        if (goOn && apiRef.current === api && api.playerState !== alphaTab.synth.PlayerState.Playing) {
          countAnyway.current = true
          actionsRef.current?.playPause()
          countAnyway.current = false
        }
      })
    }

    return {
      load,
      /**
       * Shows an edited version of the song in place of the current one,
       * keeping the track shown, tempo, mute and solo, position and looping.
       * `firstChangedBar` lets alphaTab lay out only what changed.
       */
      replaceScore: (
        score: alphaTab.model.Score,
        trackIndex: number,
        firstChangedBar?: number,
        trackChange?: { kind: 'insert' | 'delete'; at: number } | null,
      ) =>
        withApi((api) => {
          const current = stateRef.current
          leadIn.current = null
          const exists = (index: number) => index < score.tracks.length
          // Mute and solo follow their tracks when a track is added or removed.
          const moved = (index: number): number | null => {
            if (!trackChange) return index
            if (trackChange.kind === 'insert') return index >= trackChange.at ? index + 1 : index
            if (index === trackChange.at) return null
            return index > trackChange.at ? index - 1 : index
          }
          const pick = (flag: 'muted' | 'solo') =>
            current.tracks
              .filter((t) => t[flag])
              .map((t) => moved(t.index))
              .filter((index): index is number => index !== null && exists(index))
          const volumes: Record<number, number> = {}
          for (const track of current.tracks) {
            const index = moved(track.index)
            if (index !== null && exists(index) && track.volume !== 1) volumes[index] = track.volume
          }
          const sounds: TrackSounds = {}
          for (const [track, program] of Object.entries(current.sounds)) {
            const index = moved(Number(track))
            if (index !== null && exists(index)) sounds[index] = program
          }
          pendingSettings.current = {
            speed: current.speed,
            trackIndex: exists(trackIndex) ? trackIndex : null,
            mutedTracks: pick('muted'),
            soloTracks: pick('solo'),
            volumes,
            pitch: current.pitch,
            sounds,
            // None: editing is only offered with the tab as written.
          }
          // A second edit can come before the first one's song is ready; the
          // position and selection to keep are still those from before the first.
          // The position shown is used rather than the player's, which reads
          // 0 while an edited song's MIDI is still being prepared.
          keepAfterEdit.current ??= {
            tick: current.currentTick,
            isLooping: api.isLooping,
            selection: selectedBars.current,
          }
          const selection = keepAfterEdit.current.selection
          restoreSelection.current = selection ? { ...selection, drawn: false, midi: false } : null
          api.renderScore(score, [exists(trackIndex) ? trackIndex : 0], {
            reuseViewport: true,
            firstChangedMasterBar: firstChangedBar,
          })
        }),
      /** Bars of the current selection, if any. */
      selection: () => selectedBars.current,
      dismissError: () => setState((s) => ({ ...s, error: null })),
      /** Wakes the sound, if the browser put it to sleep; only works from a tap or key press. */
      wake: () =>
        withApi((api) => {
          prepareWorkletScope(api)
          wakeAudio(api)
        }),
      playPause: () =>
        withApi((api) => {
          if (recounting.current) {
            recounting.current = false
            return
          }
          prepareWorkletScope(api)
          const asleep = wakeAudio(api)
          // "Playing" with the audio asleep means nothing could be heard:
          // waking it is what the tap was for, not pausing.
          if (asleep && api.playerState === alphaTab.synth.PlayerState.Playing) return
          if (api.playerState === alphaTab.synth.PlayerState.Playing || api.countInVolume <= 0) {
            if (api.playerState === alphaTab.synth.PlayerState.Playing || !startLeadIn(api)) api.playPause()
            return
          }
          if (startLeadIn(api)) return
          // With a count-in, playback goes back to the start of the bar, as a practice take does.
          const from = countInStart(api)
          if (from === null) {
            api.playPause()
            return
          }
          if (startingPlay.current) return
          startingPlay.current = true
          setState((s) => ({ ...s, currentTick: from }))
          void moveAndDraw(api, from).then(() => {
            startingPlay.current = false
            if (apiRef.current === api && api.playerState !== alphaTab.synth.PlayerState.Playing) api.play()
          })
        }),
      stop: () =>
        withApi((api) => {
          recounting.current = false
          api.stop()
          // While playing, the player's report of stopping does this.
          if (api.playerState !== alphaTab.synth.PlayerState.Playing) releaseLeadIn()
        }),
      releaseLeadIn,
      /** Starts again from `tick` with a new count-in; playing, it stops first. */
      countInFrom: (tick: number) => withApi((api) => recount(api, tick)),
      /** Whether something else plays the song now (a take, listening back, the editor). */
      setOthersPlaying: (busy: boolean) => {
        othersPlaying.current = busy
      },
      holdRange: (held: { range: { startTick: number; endTick: number } | null } | null) => {
        heldRange.current = held
      },
      /** Back to the start of the selected bars, or of the song; playing goes on from there. */
      restart: () =>
        withApi((api) => {
          // During a run-up the range is widened; the selection is where a new one starts from.
          if (countingInNow.current) {
            recount(api, leadIn.current?.startTick ?? api.playbackRange?.startTick ?? 0)
            return
          }
          const tick = api.playbackRange?.startTick ?? 0
          api.tickPosition = tick
          setState((s) => ({ ...s, currentTick: tick }))
          if (viewportRef.current && !stateRef.current.isPlaying) scrollToPosition(api, viewportRef.current)
        }),
      seek: (tick: number) =>
        withApi((api) => {
          api.tickPosition = tick
          setState((s) => ({ ...s, currentTick: tick }))
        }),
      setSpeed: (speed: number) =>
        withApi((api) => {
          const next = clampSpeed(speed)
          api.playbackSpeed = next
          setState((s) => ({ ...s, speed: next }))
        }),
      /** Shifts the song by a number of semitones, to play it on a guitar tuned differently. */
      setPitch: (pitch: number) =>
        withApi((api) => {
          const next = clampPitch(pitch)
          if (api.score) applyPitch(api, api.score, next)
          setState((s) => ({ ...s, pitch: next }))
        }),
      /** Sets the player's capo and retuned strings for a track; null for the guitar as written. */
      setGuitarSetup: (index: number, setup: GuitarSetup | null) =>
        withApi((api) => {
          const score = api.score
          const track = score ? findTrack(api, index) : null
          if (!score || !track) return
          const kept = setTrackSetup(score, track, setup)
          // The same notes, drawn with their new frets; the sound does not change.
          if (api.tracks.includes(track)) api.render()
          setState((s) => {
            const setups = { ...s.setups }
            if (kept) setups[index] = kept
            else delete setups[index]
            return { ...s, setups, tracks: s.tracks.map((info) => (info.index === index ? { ...info, ...describeTrack(track), muted: info.muted, solo: info.solo, volume: info.volume } : info)) }
          })
        }),
      /** Plays a track with another General MIDI sound; null for the file's own. The tab is unchanged. */
      setTrackSound: (index: number, program: number | null) =>
        withApi((api) => {
          const track = findTrack(api, index)
          if (!track || track.staves.some((staff) => staff.isPercussion)) return
          const next = { ...soundsRef.current }
          if (program === null || program === track.playbackInfo.program) delete next[index]
          else next[index] = program
          soundsRef.current = next
          setState((s) => ({ ...s, sounds: next }))
          reloadSoundsRef.current?.()
        }),
      showTrack: (index: number) =>
        withApi((api) => {
          const track = findTrack(api, index)
          if (!track) return
          // The selection is drawn on the beats of the track being left, which
          // alphaTab cannot find once another track is shown. It is taken off
          // and drawn again on the new track; the section to play stays as it is.
          const selection = selectedBars.current
          forgetHighlight(api, track)
          const profile = staveProfileFor(track, loadPrefs().showNotation)
          if (api.settings.display.staveProfile !== profile) {
            api.settings.display.staveProfile = profile
            api.updateSettings()
          }
          if (selection) {
            const redraw = () => {
              api.postRenderFinished.off(redraw)
              if (selectedBars.current !== selection || api.tracks[0] !== track) return
              const beats = barsBeats(track, selection.first, selection.last)
              if (beats) api.highlightPlaybackRange(beats.start, beats.end)
            }
            api.postRenderFinished.on(redraw)
          }
          api.renderTracks([track])
          setState((s) => ({ ...s, activeTrack: index }))
        }),
      setTrackMuted: (index: number, muted: boolean) =>
        withApi((api) => {
          const track = findTrack(api, index)
          if (!track) return
          if (!instrumentsMuted.current) api.changeTrackMute([track], muted)
          patchTrack(index, { muted })
        }),
      /** Silences every track, or gives each its own mute back; the metronome is not affected. */
      setInstrumentsMuted: (muted: boolean) =>
        withApi((api) => {
          if (instrumentsMuted.current === muted) return
          instrumentsMuted.current = muted
          const score = api.score
          if (!score) return
          if (muted) api.changeTrackMute(score.tracks, true)
          else for (const track of score.tracks) api.changeTrackMute([track], stateRef.current.tracks.find((t) => t.index === track.index)?.muted ?? false)
        }),
      setTrackSolo: (index: number, solo: boolean) =>
        withApi((api) => {
          const track = findTrack(api, index)
          if (!track) return
          api.changeTrackSolo([track], solo)
          patchTrack(index, { solo })
        }),
      /** Volume of one track as a factor, 1 being as written. */
      setTrackVolume: (index: number, volume: number) =>
        withApi((api) => {
          const track = findTrack(api, index)
          if (!track) return
          const next = Math.min(MAX_VOLUME, Math.max(0, volume))
          api.changeTrackVolume([track], next)
          patchTrack(index, { volume: next })
        }),
      setMasterVolume: (volume: number) =>
        withApi((api) => {
          const next = Math.min(MAX_VOLUME, Math.max(0, volume))
          api.masterVolume = next
          savePrefs({ masterVolume: next })
          setState((s) => ({ ...s, masterVolume: next }))
        }),
      setLooping: (isLooping: boolean) =>
        withApi((api) => {
          api.isLooping = isLooping
          setState((s) => ({ ...s, isLooping }))
        }),
      clearLoopRange: () =>
        withApi((api) => {
          selectedBars.current = null
          leadIn.current = null
          api.playbackRange = null
          api.clearPlaybackRangeHighlight()
          setState((s) => ({ ...s, hasLoopRange: false }))
        }),
      /**
       * Moves the playback position to the start of a bar, or to `at`, a tick
       * within it. A count-in always counts in from the start of the bar.
       */
      jumpToBar: (bar: number, at?: number) =>
        withApi((api) => {
          const start = api.tickCache ? firstTickOfBar(api.tickCache, bar) : null
          if (start === null) return
          // While counting in, or playing with a count-in, it counts in again from there.
          if (countingInNow.current || countsInOnMove(api)) {
            recount(api, start)
            setState((s) => ({ ...s, currentBar: bar }))
            return
          }
          const tick = at ?? start
          api.tickPosition = tick
          // While playing, alphaTab follows the position itself.
          if (viewportRef.current && !stateRef.current.isPlaying) {
            scrollToPosition(api, viewportRef.current)
          }
          setState((s) => ({ ...s, currentTick: tick, currentBar: bar }))
        }),
      /** Selects a run of bars as the section to play, optionally repeating it. */
      selectBars: (firstBar: number, lastBar: number, loop: boolean) =>
        withApi((api) => {
          leadIn.current = null
          const beats = barsBeats(api.tracks[0], firstBar, Math.max(firstBar, lastBar))
          if (!beats) return
          selectedBars.current = { first: firstBar, last: Math.max(firstBar, lastBar) }
          api.highlightPlaybackRange(beats.start, beats.end)
          api.applyPlaybackRangeFromHighlight()
          // A bar of a single beat looks like "nothing selected" to alphaTab,
          // so its range is set from the bar's own ticks instead.
          if (beats.start === beats.end && api.tickCache) {
            const start = firstTickOfBar(api.tickCache, firstBar)
            const end = api.tickCache.masterBars.find((bar) => bar.masterBar.index === lastBar)?.end
            if (start !== null && end !== undefined) {
              api.playbackRange = playbackRange({ startTick: start, endTick: end })
            }
          }
          const tick = api.playbackRange?.startTick
          // During a count-in it starts over from the new bars, with their run-up.
          if (tick !== undefined && countingInNow.current) recount(api, tick)
          else if (tick !== undefined) api.tickPosition = tick
          if (loop) api.isLooping = true
          setState((s) => ({
            ...s,
            isLooping: loop || s.isLooping,
            hasLoopRange: api.playbackRange !== null,
            currentTick: tick ?? s.currentTick,
            currentBar: firstBar,
          }))
        }),
      /** Brings the playback position into view. */
      revealPosition: () =>
        withApi((api) => {
          if (viewportRef.current) scrollToPosition(api, viewportRef.current)
        }),
      /** Starts choosing bars by tapping the first and then the last one. */
      startPicking: () => setPicking({ first: null }),
      cancelPicking: () => setPicking(null),
      /**
       * Draws the tab at another size. What was at `at` (by default the top
       * of the view) stays where it was.
       */
      setZoom: (wanted: number, at?: ZoomAnchor | null) =>
        withApi((api) => {
          const zoom = clampZoom(wanted)
          const viewport = viewportRef.current
          const element = scoreRef.current
          const wrap = element?.parentElement
          // A pinch shows the new size by stretching the old drawing until the new one is ready.
          const unstretch = () => {
            if (wrap) wrap.style.transform = ''
          }
          if (zoom === stateRef.current.zoom) {
            unstretch()
            return
          }
          savePrefs({ zoom })
          setState((s) => ({ ...s, zoom }))
          const anchor = at ?? (viewport && element ? anchorAt(api, viewport, element, viewport.clientWidth / 2, 0) : null)
          api.settings.display.scale = layoutFor(zoom).scale
          api.updateSettings()
          if (!api.score) {
            unstretch()
            return
          }
          // Drawn again, alphaTab would scroll to the cursor; stopped, the place looked at is kept instead.
          const keepPlace = anchor && viewport && element && api.playerState !== alphaTab.synth.PlayerState.Playing
          if (keepPlace) api.customScrollHandler = STAY_PUT
          const drawn = () => {
            api.postRenderFinished.off(drawn)
            unstretch()
            if (anchor && viewport && element) scrollToAnchor(api, viewport, element, anchor)
            // Handed back once alphaTab has placed the cursor on the new drawing.
            if (keepPlace)
              window.setTimeout(() => {
                if (api.customScrollHandler === STAY_PUT) api.customScrollHandler = undefined
              }, 500)
          }
          api.postRenderFinished.on(drawn)
          api.render()
        }),
      setRamp: (ramp: Ramp) => {
        rampPasses.current = 0
        savePrefs({ ramp })
        setState((s) => ({ ...s, ramp }))
      },
      setMetronome: (metronome: boolean) =>
        withApi((api) => {
          api.metronomeVolume = metronome ? 1 : 0
          savePrefs({ metronome })
          setState((s) => ({ ...s, metronome }))
        }),
      setCountIn: (countIn: CountIn) =>
        withApi((api) => {
          if (countIn !== 'bar') releaseLeadIn()
          clicksHeld.current = null
          api.countInVolume = countIn === 'off' ? 0 : 1
          savePrefs({ countIn })
          setState((s) => ({ ...s, countIn }))
        }),
      setShowNotation: (showNotation: boolean) =>
        withApi((api) => {
          api.settings.display.staveProfile = staveProfileFor(api.tracks[0], showNotation)
          api.updateSettings()
          if (api.score) api.render()
          savePrefs({ showNotation })
          setState((s) => ({ ...s, showNotation }))
        }),
    }
  }, [load, releaseLeadIn])

  useEffect(() => {
    actionsRef.current = actions
  })

  return { state, actions, api, scoreRef, viewportRef, picking }
}

export type PlayerActions = ReturnType<typeof usePlayer>['actions']
