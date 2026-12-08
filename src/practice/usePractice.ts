import * as alphaTab from '@coderline/alphatab'
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { TakeRecord, TakeRecording } from '../library/types'
import { isDark, onThemeChange } from '../lib/theme'
import { takeFileName } from '../lib/format'
import type { PlayerState } from '../player/usePlayer'
import { barStartAt, leadInStart, moveAndDraw, paused, playbackRange } from '../player/seek'
import { defaultDetectorOptions, type DetectedNote, NoteDetector } from './detector'
import {
  type CalibrationMode,
  loadPracticeSettings,
  type PracticeSettings,
  type PracticeWay,
  savePracticeSettings,
} from './deviceSettings'
import { buildTimeMap, collectExpected, type TabNote } from './expectedNotes'
import type { Mark } from './grades'
import { MIN_NOTES_TO_RECORD, type MistakePassage, passageName, tallyBars } from './history'
import { colourNotes, MarkLayer } from './marks'
import {
  estimateLatency,
  isScored,
  type ListenFor,
  matchAfterRunUp,
  matchOptionsFor,
  type NoteGrade,
  type PlayedNote,
  type PracticeSummary,
  summarize,
  type TimingLeeway,
} from './matching'
import { type InputDevice, listInputs, MicInput } from './micInput'
import { encodeRecording, LEAD_MS, TAIL_MS } from './recording'
import { downloadFile, encodeTake } from './takeFile'
import { describeTake, inputLevel, readTakeReport, type TakeDetails } from './takeReport'
import { tallyTiming } from './tendencies'
import { WaitFollower, type WaitOutcome, type WaitSummary, type WaitTarget } from './waitMode'
import { trainerOutcome, type TrainerSettings } from './trainer'

export type TakeKind = 'practice' | 'measure'

export interface PracticeResult {
  summary: PracticeSummary
  /** Delay between tab and microphone used for scoring, in ms. */
  latencyMs: number
  /** Where that delay came from. */
  latencySource: 'measured' | 'estimated' | 'remembered' | 'none'
  /** The take scored timing alone. */
  rhythm: boolean
}

/** What a finished take adds to the song's practice history. */
export type NewTake = Omit<TakeRecord, 'id' | 'songId' | 'at'>
/** What was heard during it, kept so it can be listened to. */
export type NewRecording = Omit<TakeRecording, 'takeId' | 'songId' | 'at'>

export interface PracticeOptions {
  setSpeed: (speed: number) => void
  /** Called with every finished take that is worth remembering. */
  /** `recording` makes the take's recording, when wanted; it takes a moment, so it is left to the caller. */
  onTake: (take: NewTake, recording: (() => NewRecording | null) | null) => void
  /** Plays the song without a take. */
  playSong: () => void
  /** Ends a plain Play's run-up, so the playback range is the selection again. */
  releaseLeadIn: () => void
  /** Brings the playback position into view. */
  reveal: () => void
  /** Tells the player what the playback range should go back to while a take has widened it; null when it no longer has. */
  holdRange: (held: { range: { startTick: number; endTick: number } | null } | null) => void
  /** Selects bars as the section to play, without turning Loop on. */
  selectBars: (first: number, last: number) => void
}

export interface TrainerState extends TrainerSettings {
  /** True from the first round until the trainer finishes or is stopped, including the pauses between rounds. */
  running: boolean
  round: number
  /** How the last round went and what comes next, in words. */
  status: string | null
  /** While practising your mistakes: which passage, such as "Your mistakes, 1 of 3: bar 12". */
  focus: string | null
}

export interface PracticeState {
  /** Whether practice is on: its panel is showing and Play starts a take. */
  open: boolean
  /** What Play starts. */
  way: PracticeWay
  /** `following`: wait mode, in which the tab holds at each note until it is played. */
  phase: 'idle' | 'starting' | 'recording' | 'following' | 'results'
  kind: TakeKind
  error: string | null
  /** Outcome of the last delay measurement, in words. */
  notice: string | null
  micReady: boolean
  /** Waiting for the microphone, or for permission to use it. */
  micOpening: boolean
  inputs: InputDevice[]
  inputId: string | null
  /** Input level from 0 to 1, for the meter. */
  level: number
  mode: CalibrationMode
  /** Measured delay for the current input, if it has been measured. */
  measuredMs: number | null
  /** `heard` counts everything heard in the take, right or wrong. */
  live: { hit: number; total: number; heard: number } | null
  result: PracticeResult | null
  /** Whether notes in the tab are currently coloured with results. */
  marked: boolean
  /** Whether results are marked on the notes while the song is still playing. */
  liveMarks: boolean
  trainer: TrainerState
  /** How strictly timing is judged. */
  leeway: TimingLeeway
  /** Whether takes score the notes and their timing, or the timing alone. */
  listen: ListenFor
  /**
   * While practising with Loop on: each pass round the loop is scored on its
   * own. Accuracy of every finished pass of the current take, oldest first.
   */
  passes: number[]
  /** Number of the pass being played, from 1; 0 when not looping. */
  pass: number
  /** Whether the last take's recording is still held and can be saved to a file. */
  canSave: boolean
  /** The note wait mode is holding at. */
  wait: WaitProgress | null
  /** How the last go in wait mode went. */
  waitSummary: WaitSummary | null
}

export interface WaitProgress {
  /** Notes got past in this time through, and how many there are. */
  index: number
  total: number
  /** Bar the note is in, counted from 0. */
  bar: number
  /** What was last heard instead of the right note: a pitch, or a chord that was not complete. */
  wrong: number | 'chord' | null
  /** Finished times through, with Loop on. */
  passes: number
}

const initialState: PracticeState = {
  open: false,
  way: 'score',
  phase: 'idle',
  kind: 'practice',
  error: null,
  notice: null,
  micReady: false,
  micOpening: false,
  inputs: [],
  inputId: null,
  level: 0,
  mode: 'auto',
  measuredMs: null,
  live: null,
  result: null,
  marked: false,
  liveMarks: true,
  trainer: { threshold: 0.9, step: 0.05, running: false, round: 0, status: null, focus: null },
  leeway: 'normal',
  listen: 'notes',
  passes: [],
  pass: 0,
  canSave: false,
  wait: null,
  waitSummary: null,
}

const percent = (share: number) => `${Math.round(share * 100)}%`
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** "bar 3, bars 7–8 and bar 12". */
function listNames(passages: MistakePassage[]): string {
  const names = passages.map(passageName)
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** Which passage of your mistakes is under way, in words. */
function drillFocus(drill: { passages: MistakePassage[]; index: number }): string {
  const where = passageName(drill.passages[drill.index])
  return drill.passages.length === 1 ? `Your mistakes: ${where}` : `Your mistakes, ${drill.index + 1} of ${drill.passages.length}: ${where}`
}

/** Pause between two rounds of the speed trainer, in ms. */
const TRAINER_PAUSE_MS = 2500
/** Ticks (960 to a quarter note) the reported playback position may be past the real one. */
const POSITION_SLACK = 2
/** Longest stretch of input kept for saving a take, in seconds. */
const MAX_SAVED_SEC = 600

/**
 * One run through the notes of a take. A take is one pass, unless Loop is on:
 * then playback jumps back at the end of the section, the song's clock jumps
 * back with it, and every time round is scored as a pass of its own.
 */
interface Pass {
  number: number
  /** Samples of (page clock − song clock), one per player position update. */
  anchors: number[]
  /** Furthest point of the song reached in this pass, in ms. */
  reachedMs: number
  /** Page time at which the pass began and ended, for picking out the notes heard during it. */
  startedAt: number
  endedAt: number | null
  /** Set once the pass has been scored. */
  done: boolean
  /** Waits for the pass's last notes before scoring it. */
  timer: number | null
}

/** A go in wait mode. */
interface WaitRun {
  follower: WaitFollower<WaitNote>
  detector: NoteDetector
  /** Audio fed to the detector, in samples. */
  fed: number
  sampleRate: number
  trackIndex: number
  pitch: number
  marks: Map<alphaTab.model.Note, Mark>
  /** Times through already shown, to see when it goes round. */
  passesShown: number
  /** The song being followed. */
  score: alphaTab.model.Score
}

type WaitNote = TabNote & WaitTarget

/** A tab note as wait mode needs it: whether it may sound unpicked, and the grace notes before it. */
function waitNote(note: TabNote, pitch: number): WaitNote {
  const beat = note.notes[0]?.beat
  const grace: number[] = []
  for (let before = beat?.previousBeat; before && before.graceType !== 0; before = before.previousBeat) {
    for (const item of before.notes) if (!item.isDead) grace.push(item.realValue + pitch)
  }
  const slurred = note.notes.some((item) => item.isHammerPullDestination || item.isSlurDestination || item.slideOrigin !== null)
  return { ...note, legato: slurred || grace.length > 0, grace }
}

const WAIT_MARK: Record<WaitOutcome, Mark> = { firstTry: 'onTime', retried: 'late', skipped: 'missed' }

/** What a scored pass left behind, for showing once the take is over. */
interface PassOutcome {
  result: PracticeResult
  grades: Map<alphaTab.model.Note, NoteGrade>
}

interface Take {
  kind: TakeKind
  trackIndex: number
  /** Strings on the practised track, so the report can number them as players do. */
  strings: number
  expected: TabNote[]
  /** Notes of the bar played before the selection as a run-up; heard, but not scored. */
  runUp: TabNote[]
  played: DetectedNote[]
  detector: NoteDetector
  /** The input as it was heard, kept so the take can be saved for troubleshooting. */
  audio: Float32Array[]
  audioSamples: number
  /** What the last scoring made of the take, for the same purpose. */
  report: (() => Record<string, unknown>) | null
  /** Position in the microphone's audio at which this take's detector started, in seconds. */
  micStartSec: number | null
  passes: Pass[]
  /** Whether playback loops over `range`, making a new pass each time round. */
  looping: boolean
  /** The ticks the take scores, from where it started to where it ends. */
  range: { startTick: number; endTick: number }
  /** How long one time round the loop takes, run-up bar included, in ms at the take's speed. */
  loopMs: number
  /** The latest scored pass, kept for the end of a looped take. */
  lastOutcome: PassOutcome | null
  speed: number
  /** Scores the timing alone: any note counts, and muted notes are expected too. */
  rhythm: boolean
  /** When Start was pressed; the passes and trainer rounds of one press share it. */
  sitting: number
  /** Semitones the song was shifted by when the take began. */
  pitch: number
  sawPlaying: boolean
  /** Set when the player ended the take by hand rather than by reaching the end. */
  userStopped: boolean
  /** Set once playback has stopped and the take is only waiting for its last notes. */
  ending: boolean
  /** Timer for that wait. */
  tailTimer: number | null
  cleanup: () => void
}

/** What was heard during one pass, cut from the take's audio, lined up with the song. */
function recordingOf(take: Take, pass: Pass, expected: TabNote[], heardAt: (songMs: number) => number, sampleRate: number): NewRecording | null {
  const runUp = take.runUp.filter((note) => note.timeMs <= pass.reachedMs)
  const first = runUp[0] ?? expected[0]
  const last = expected.at(-1)
  if (!first || !last) return null
  const startMs = first.timeMs - LEAD_MS
  const fromSec = heardAt(startMs)
  // Not before the audio began; the song time moves on with the cut.
  const from = Math.max(0, fromSec)
  const to = Math.min(take.audioSamples / sampleRate, heardAt(last.timeMs + TAIL_MS))
  if (!(to - from > 0.5)) return null
  const wav = encodeRecording(take.audio, sampleRate, from, to)
  return {
    wav: wav.buffer,
    songStartMs: startMs + (from - fromSec) * 1000,
    // From the start of the bar of the first note heard.
    startTick: first.tick - (first.notes[0]?.beat.playbackStart ?? 0),
    endTick: take.range.endTick,
    speed: take.speed,
    trackIndex: take.trackIndex,
    pitch: take.pitch,
  }
}

function newPass(number: number): Pass {
  return { number, anchors: [], reachedMs: 0, startedAt: performance.now(), endedAt: null, done: false, timer: null }
}

/** Page time to wait after a pass for its last notes to arrive through headphones and microphone. */
function tailWaitMs(latencyMs: number): number {
  return Math.min(1200, Math.max(300, latencyMs + 250))
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function describeMicError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Microphone access was blocked. Allow it for this site in your browser settings, then try again.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No microphone or audio input was found.'
  }
  if (name === 'NotReadableError') {
    return 'The audio input is in use by another app.'
  }
  return 'Could not open the audio input.'
}

/**
 * Practice mode: listens to the instrument while the song plays, matches
 * what it hears against the shown track, and reports accuracy and timing.
 */
export function usePractice(
  api: alphaTab.AlphaTabApi | null,
  player: PlayerState,
  /** Element laid over the score, in which result marks are drawn. */
  marksRef: RefObject<HTMLElement | null>,
  options: PracticeOptions,
) {
  const [state, setState] = useState<PracticeState>(() => {
    const settings = loadPracticeSettings()
    return {
      ...initialState,
      way: settings.way,
      mode: settings.mode,
      liveMarks: settings.liveMarks,
      leeway: settings.leeway,
      listen: settings.listen,
      trainer: { ...initialState.trainer, ...settings.trainer },
    }
  })
  /** What Play starts, as shown; storage may hold another tab's choice, or refuse this one. */
  const wayRef = useRef<PracticeWay>(state.way)
  const layerRef = useRef<MarkLayer | null>(null)
  /** The speed trainer's progress; `timer` is set during the pause between rounds. */
  const trainerRef = useRef<{
    running: boolean
    round: number
    timer: number | null
    /** The ticks round 1 played, so later rounds play the same notes. */
    range?: { startTick: number; endTick: number }
    /** Practising your mistakes: the passages, one after another, and the one under way. */
    drill?: { passages: MistakePassage[]; index: number }
  }>({
    running: false,
    round: 0,
    timer: null,
  })
  const optionsRef = useRef(options)
  const micRef = useRef<MicInput | null>(null)
  const takeRef = useRef<Take | null>(null)
  const waitRef = useRef<WaitRun | null>(null)
  /** Counts goes in wait mode, so a slow start can tell it was called off. */
  const waitRequest = useRef(0)
  const syncWaitRef = useRef<(run: WaitRun) => void>(() => {})
  /** True while wait mode is getting ready, before it is listening. */
  const waitStarting = useRef(false)
  const micLostRef = useRef<(mic: MicInput) => void>(() => {})
  /** The last finished practice take, held until the next one starts. */
  const savedRef = useRef<Take | null>(null)
  /** Title of the song that take was of, to name its file. */
  const savedTitle = useRef('')
  const markedRef = useRef<Map<alphaTab.model.Note, Mark>>(new Map())
  const lastLevelAt = useRef(0)
  /** Counts microphone open and close requests, so a slow open can tell it was superseded. */
  const micRequest = useRef(0)
  /** When Start was last pressed. */
  const sittingRef = useRef(0)
  // The latest player state, readable from event handlers without re-subscribing.
  const playerRef = useRef(player)
  // alphaTab is driven imperatively, so it is reached through a ref as well.
  const apiRef = useRef(api)
  useEffect(() => {
    playerRef.current = player
    apiRef.current = api
    optionsRef.current = options
  })

  // The layer of result marks follows the score: it is redrawn whenever
  // the score is laid out again (resize, another track, notation on or off).
  useEffect(() => {
    const element = marksRef.current
    if (!api || !element) return
    const layer = new MarkLayer(element, api)
    layerRef.current = layer
    const redraw = () => layer.redraw()
    api.postRenderFinished.on(redraw)
    return () => {
      api.postRenderFinished.off(redraw)
      layer.clear()
      layerRef.current = null
    }
  }, [api, marksRef])

  const patch = useCallback((partial: Partial<PracticeState>) => {
    setState((s) => ({ ...s, ...partial }))
  }, [])

  const updateSettings = useCallback((change: (settings: PracticeSettings) => void) => {
    const settings = loadPracticeSettings()
    change(settings)
    savePracticeSettings(settings)
    return settings
  }, [])

  const clearMarks = useCallback(() => {
    layerRef.current?.clear()
    if (markedRef.current.size === 0) return
    for (const note of markedRef.current.keys()) note.style = undefined
    markedRef.current.clear()
    if (api?.score) api.render()
    patch({ marked: false })
  }, [api, patch])

  /** Colours the marked notes in the tab for the current light or dark theme. */
  const paintMarked = useCallback(() => {
    colourNotes(markedRef.current, isDark())
  }, [])

  // The result colours differ between the light and the dark theme.
  useEffect(() => {
    return onThemeChange(() => {
      if (markedRef.current.size === 0) return
      paintMarked()
      if (apiRef.current?.score) apiRef.current.render()
    })
  }, [paintMarked])

  const closeMic = useCallback(() => {
    micRequest.current++
    micRef.current?.close()
    micRef.current = null
  }, [])

  const openMic = useCallback(
    async (deviceId: string | null): Promise<MicInput | null> => {
      closeMic()
      const request = micRequest.current
      patch({ micOpening: true })
      try {
        let mic: MicInput
        try {
          mic = await MicInput.open(deviceId)
        } catch (error) {
          // A remembered device that has been unplugged: fall back to the default input.
          if (!deviceId || !(error instanceof DOMException) || error.name !== 'OverconstrainedError') {
            throw error
          }
          mic = await MicInput.open(null)
        }
        // The panel may have been closed, or another input chosen, while the
        // browser was still asking for permission.
        if (request !== micRequest.current) {
          mic.close()
          return null
        }
        micRef.current = mic
        mic.onLost = () => micLostRef.current(mic)
        mic.onBlock = (block) => {
          const run = waitRef.current
          if (run) {
            run.detector.feed(block.samples)
            run.fed += block.samples.length
            syncWaitRef.current(run)
          }
          const take = takeRef.current
          if (take) {
            take.micStartSec ??= block.frame / mic.sampleRate
            take.detector.feed(block.samples)
            if (take.audioSamples < MAX_SAVED_SEC * mic.sampleRate) {
              take.audio.push(block.samples)
              take.audioSamples += block.samples.length
            }
          }
          const now = performance.now()
          if (now - lastLevelAt.current > 90) {
            lastLevelAt.current = now
            let peak = 0
            for (let i = 0; i < block.samples.length; i++) {
              const value = Math.abs(block.samples[i])
              if (value > peak) peak = value
            }
            setState((s) => (Math.abs(s.level - peak) > 0.01 ? { ...s, level: peak } : s))
          }
        }
        const inputs = await listInputs()
        if (request !== micRequest.current) return null
        const settings = updateSettings((s) => {
          s.inputId = mic.deviceId || null
        })
        patch({
          micReady: true,
          micOpening: false,
          error: null,
          inputs,
          inputId: mic.deviceId || null,
          measuredMs: settings.measured[mic.deviceId] ?? null,
        })
        return mic
      } catch (error) {
        // Superseded: what took its place reports for itself.
        if (request !== micRequest.current) return null
        patch({ micReady: false, micOpening: false, error: describeMicError(error) })
        return null
      }
    },
    [closeMic, patch, updateSettings],
  )

  /**
   * Scores what has been heard against the notes the take has reached, and
   * returns the part belonging to one pass. All passes of a loop are laid
   * end to end on one timeline and matched together, so every heard note
   * counts at most once, however close it is to the turn of the loop.
   * `final` says that playback is over; otherwise the newest notes, whose
   * sound may not have arrived yet, are left out.
   */
  const score = useCallback((take: Take, pass: Pass, mic: MicInput, final: boolean) => {
    const own = take.passes.indexOf(pass)
    // (page clock − song clock) per pass. A pass that has only just begun
    // borrows the one before it, moved on by one time round the loop.
    const anchors: (number | null)[] = []
    take.passes.forEach((item, index) => {
      const previous = index > 0 ? anchors[index - 1] : null
      anchors.push(
        item.anchors.length > 0 ? median(item.anchors) : previous !== null ? previous + take.loopMs : null,
      )
    })
    if (own < 0 || anchors[own] === null || anchors[0] === null) return null
    const last = take.passes.length - 1
    // Each turn of a loop takes a little longer than written (alphaTab
    // pauses briefly at the jump), so passes are placed on the timeline by
    // when they actually played, measured against the first one.
    const base = anchors[0]
    const shift = anchors.map((anchor) => (anchor === null ? null : anchor - base))

    const settings = loadPracticeSettings()
    const measured = settings.measured[mic.deviceId]
    const options = matchOptionsFor(settings.leeway, take.rhythm ? 'rhythm' : 'notes')

    // The notes every pass has reached, on the shared timeline.
    const timeline: { note: TabNote; pass: number; timeMs: number; midi: number[] }[] = []
    const runUpLine: { pass: number; timeMs: number; midi: number[] }[] = []
    take.passes.forEach((item, index) => {
      const offset = shift[index]
      if (offset === null) return
      for (const note of take.expected) {
        if (note.timeMs > item.reachedMs) continue
        timeline.push({ note, pass: index, timeMs: note.timeMs + offset, midi: note.midi })
      }
      for (const note of take.runUp) {
        if (note.timeMs <= item.reachedMs) runUpLine.push({ pass: index, timeMs: note.timeMs + offset, midi: note.midi })
      }
    })
    // Heard notes, on the first pass's clock.
    const micStart = take.micStartSec ?? 0
    const played: PlayedNote[] = take.played.map((note) => ({
      timeMs: mic.toPageTimeMs(micStart + note.timeSec) - base,
      midi: note.midi,
      // Filled in a moment after the note itself; needed to score chords.
      present: note.present,
    }))

    const allNotes = [...timeline, ...runUpLine].sort((a, b) => a.timeMs - b.timeMs)
    const preferMs = measured ?? settings.learned[mic.deviceId]
    let estimate = estimateLatency(allNotes, played, { preferMs })
    // Pitches line the playing up with the tab best. When only timing
    // counts they may not be heard at all, and every attack is used instead.
    const byPitch = estimate !== null
    if (!estimate && take.rhythm) estimate = estimateLatency(allNotes, played, { preferMs, anyPitch: true })
    let latencyMs = 0
    let latencySource: PracticeResult['latencySource'] = 'none'
    if (take.kind === 'practice' && settings.mode === 'measured' && measured !== undefined) {
      latencyMs = measured
      latencySource = 'measured'
    } else if (estimate) {
      latencyMs = estimate.latencyMs
      latencySource = 'estimated'
    } else if (settings.learned[mic.deviceId] !== undefined) {
      latencyMs = settings.learned[mic.deviceId]
      latencySource = 'remembered'
    }
    // While still playing, the newest notes of the pass under way wait for their sound.
    const latest = take.passes[last].reachedMs + (shift[last] ?? 0)
    const horizon = final ? Number.POSITIVE_INFINITY : latest - 250 - Math.max(0, latencyMs)
    const scored = timeline.filter((entry) => entry.pass < last || entry.timeMs <= horizon)
    // A run-up note takes part as soon as its sound can have arrived, without the margin scored
    // notes wait for: at the turn of a loop it must claim its sound from the pass before.
    const runUpBy = final ? Number.POSITIVE_INFINITY : latest - Math.max(0, latencyMs)
    const runUpHeard = runUpLine.filter((entry) => entry.pass < last || entry.timeMs <= runUpBy)
    const { results, usedPlayed } = matchAfterRunUp(scored, runUpHeard, played, latencyMs, options)

    const expected: TabNote[] = []
    const ownResults: typeof results = []
    scored.forEach((entry, index) => {
      if (entry.pass !== own) return
      expected.push(entry.note)
      ownResults.push(results[index])
    })
    // Wrong or extra notes of this pass: unmatched ones heard within its notes.
    let extraNotes = 0
    if (expected.length > 0) {
      const offset = shift[own] ?? 0
      const from = expected[0].timeMs + offset - options.windowMs
      const to = expected[expected.length - 1].timeMs + offset + options.windowMs
      played.forEach((note, index) => {
        const at = note.timeMs - latencyMs
        if (!usedPlayed.has(index) && at >= from && at <= to) extraNotes++
      })
    }
    // Everything needed to see afterwards why a note was or was not counted.
    // `wavSec` places a note in the saved recording.
    const wavSec = (timeMs: number) => mic.fromPageTimeMs(timeMs + base) - micStart
    take.report = () => ({
      sampleRate: mic.sampleRate,
      input: { label: mic.label, settings: mic.trackSettings },
      savedSec: take.audioSamples / mic.sampleRate,
      speed: take.speed,
      looping: take.looping,
      loopMs: take.loopMs,
      passes: take.passes.length,
      leeway: settings.leeway,
      match: options,
      detector: defaultDetectorOptions,
      latencyMs,
      latencySource,
      latencySupport: estimate?.support ?? null,
      measuredMs: measured ?? null,
      learnedMs: settings.learned[mic.deviceId] ?? null,
      strings: take.strings,
      runUp: runUpHeard.map((entry) => ({ wavSec: wavSec(entry.timeMs + latencyMs), midi: entry.midi })),
      expected: scored.map((entry, index) => ({
        pass: entry.pass,
        bar: entry.note.bar,
        tick: entry.note.tick,
        midi: entry.midi,
        places: entry.note.notes.map((note) => ({ string: note.string, fret: note.fret })),
        timeMs: entry.timeMs,
        // Where its sound should be in the recording, the delay included.
        wavSec: wavSec(entry.timeMs + latencyMs),
        grade: results[index].grade,
        offsetMs: results[index].offsetMs,
      })),
      heard: played.map((note, index) => ({
        wavSec: take.played[index].timeSec,
        timeMs: note.timeMs,
        midi: note.midi,
        present: note.present,
        matched: usedPlayed.has(index),
      })),
    })
    if (process.env.NODE_ENV === 'development') {
      // Lets automated checks see what was heard and how it lined up.
      ;(window as unknown as { __riffmasterTake?: unknown }).__riffmasterTake = {
        played,
        expected: expected.map((note) => ({ timeMs: note.timeMs + (shift[own] ?? 0), midi: note.midi })),
        latencyMs,
        latencySource,
        anchors: pass.anchors.length,
        passes: take.passes.length,
        // The whole timeline, for checking how a loop's passes line up.
        loopMs: take.loopMs,
        passAnchors: anchors,
        passStarts: take.passes.map((item) => item.startedAt),
        timeline: scored.map((entry, index) => ({
          pass: entry.pass,
          timeMs: entry.timeMs,
          midi: entry.midi,
          grade: results[index].grade,
          offsetMs: results[index].offsetMs,
        })),
      }
    }
    // Where a moment of this pass's song is in the audio heard, in seconds, the delay included.
    const heardAt = (songMs: number) => wavSec(songMs + (shift[own] ?? 0) + latencyMs)
    return { expected, results: ownResults, extraNotes, latencyMs, latencySource, estimate, byPitch, heardAt }
  }, [])

  /** Ends the speed trainer, cancelling a round that is waiting to start. */
  const endTrainer = useCallback((status: string | null) => {
    const run = trainerRef.current
    if (run.timer !== null) window.clearTimeout(run.timer)
    trainerRef.current = { running: false, round: 0, timer: null }
    setState((s) =>
      s.trainer.running || s.trainer.status !== status || s.trainer.focus !== null
        ? { ...s, trainer: { ...s.trainer, running: false, round: 0, status, focus: null } }
        : s,
    )
  }, [])

  /**
   * Selects a passage of your mistakes and sets its tempo. Returns the ticks
   * it covers, or null when the song no longer has those bars.
   */
  const nextPassage = useCallback((passage: MistakePassage) => {
    const api = apiRef.current
    const count = api?.score?.masterBars.length ?? 0
    if (!api || passage.first >= count) return null
    optionsRef.current.selectBars(passage.first, Math.min(passage.last, count - 1))
    optionsRef.current.setSpeed(passage.speed)
    const range = api.playbackRange
    return range ? { startTick: range.startTick, endTick: range.endTick } : null
  }, [])

  // `start` and `complete` call each other across the pause between trainer rounds.
  const startRef = useRef<(kind: TakeKind, nextRound?: boolean) => Promise<void>>(async () => {})

  /** Drops a take without scoring it. */
  const abortTake = useCallback(() => {
    endTrainer(null)
    const take = takeRef.current
    if (!take) return
    takeRef.current = null
    if (take.tailTimer !== null) window.clearTimeout(take.tailTimer)
    for (const pass of take.passes) if (pass.timer !== null) window.clearTimeout(pass.timer)
    if (!take.ending) take.cleanup()
  }, [endTrainer])

  /**
   * Scores a finished pass: remembers the delay it found, adds it to the
   * practice history, and keeps its grades for showing later.
   */
  const evaluate = useCallback(
    (take: Take, pass: Pass, mic: MicInput, final: boolean) => {
      const scored = score(take, pass, mic, final)
      if (!scored || scored.expected.filter(isScored).length === 0) return null
      // A delay found from timing alone may be a note out, and is not remembered.
      if (scored.latencySource === 'estimated' && scored.byPitch && scored.estimate && scored.estimate.support >= 8) {
        const learned = Math.round(scored.estimate.latencyMs)
        updateSettings((s) => {
          s.learned[mic.deviceId] = learned
        })
      }
      // A note that is played more than once (repeats) shows its worst result.
      const rank: NoteGrade[] = ['onTime', 'early', 'late', 'missed']
      const grades = new Map<alphaTab.model.Note, NoteGrade>()
      scored.expected.forEach((note, index) => {
        const grade = scored.results[index].grade
        if (grade === 'unscored') return
        for (const tabNote of note.notes) {
          const previous = grades.get(tabNote)
          if (!previous || rank.indexOf(grade) > rank.indexOf(previous)) grades.set(tabNote, grade)
        }
      })
      const summary = summarize(scored.results, scored.extraNotes)
      // A take in which nothing was heard is not practice, just a run-through.
      if (summary.scored >= MIN_NOTES_TO_RECORD && summary.hit > 0) {
        const bars = scored.expected.map((note) => note.bar)
        optionsRef.current.onTake(
          {
            trackIndex: take.trackIndex,
            speed: take.speed,
            startBar: Math.min(...bars),
            endBar: Math.max(...bars),
            scored: summary.scored,
            onTime: summary.onTime,
            early: summary.early,
            late: summary.late,
            missed: summary.missed,
            accuracy: summary.accuracy,
            bars: tallyBars(bars, scored.results),
            trainer: trainerRef.current.running,
            ...(take.rhythm ? { rhythm: true } : {}),
            // Time spent playing; a pass left running for ages is not all practice.
            durationMs: Math.round(Math.min(30 * 60_000, Math.max(0, (pass.endedAt ?? performance.now()) - pass.startedAt))),
            // With a delay that may be a note out, who is early and who is late cannot be told.
            timing:
              scored.latencySource === 'measured' || (scored.latencySource === 'estimated' && scored.byPitch && !scored.estimate?.ambiguous)
                ? tallyTiming(
                    scored.expected.map((note, index) => {
                      const single = note.notes.length === 1 ? note.notes[0] : null
                      return {
                        // The bar and the beat in it: a repeat is not another place.
                        place: note.bar * 100_000 + (note.notes[0]?.beat.playbackStart ?? 0),
                        timeMs: note.timeMs,
                        string: single?.string ?? null,
                        fret: single?.fret ?? null,
                        offsetMs: scored.results[index].offsetMs,
                      }
                    }),
                    scored.latencySource === 'measured',
                    take.sitting,
                  )
                : undefined,
          },
          take.kind === 'practice' ? () => recordingOf(take, pass, scored.expected, scored.heardAt, mic.sampleRate) : null,
        )
      }
      const outcome: PassOutcome = {
        result: { summary, latencyMs: Math.round(scored.latencyMs), latencySource: scored.latencySource, rhythm: take.rhythm },
        grades,
      }
      take.lastOutcome = outcome
      return outcome
    },
    [score, updateSettings],
  )

  /** Scores a pass of a looped take once its last notes have had time to arrive. */
  const completePass = useCallback(
    (take: Take, pass: Pass) => {
      if (pass.done) return
      pass.done = true
      pass.timer = null
      const mic = micRef.current
      // The next pass is still playing.
      const outcome = mic ? evaluate(take, pass, mic, false) : null
      if (!outcome) return
      setState((s) => ({
        ...s,
        passes: [...s.passes, outcome.result.summary.accuracy],
        result: outcome.result,
      }))
    },
    [evaluate],
  )

  const complete = useCallback((take: Take) => {
    if (takeRef.current !== take) return
    const mic = micRef.current
    takeRef.current = null
    take.detector.flush()
    const last = take.passes[take.passes.length - 1]
    last.endedAt ??= performance.now()

    if (take.kind === 'measure') {
      const scored = mic ? score(take, last, mic, true) : null
      layerRef.current?.clear()
      if (!mic || !scored?.estimate || scored.estimate.support < 5) {
        patch({
          phase: 'idle',
          live: null,
          notice:
            'Could not hear the track clearly enough to measure the delay. Hold the earbud right against the microphone, turn the volume up, and try again.',
        })
        return
      }
      const latencyMs = Math.round(scored.estimate.latencyMs)
      updateSettings((s) => {
        s.measured[mic.deviceId] = latencyMs
        s.mode = 'measured'
      })
      patch({
        phase: 'idle',
        live: null,
        mode: 'measured',
        measuredMs: latencyMs,
        notice: `Measured a delay of ${latencyMs} ms for this input.`,
      })
      return
    }

    // Passes of a loop still waiting for their last notes are scored now.
    for (const pass of take.passes) {
      if (pass === last || pass.done) continue
      if (pass.timer !== null) window.clearTimeout(pass.timer)
      completePass(take, pass)
    }
    last.done = true
    // In a loop, the pass that Stop cut short is left out: the passes before
    // it are complete, and a few notes into a new pass are not a result.
    const cutShort = take.looping && take.passes.length > 1
    const outcome = mic && !cutShort ? evaluate(take, last, mic, true) : null
    // A loop stopped just after starting a new pass shows the pass before.
    const shown = outcome ?? take.lastOutcome
    if (!shown) {
      layerRef.current?.clear()
      endTrainer(null)
      patch({
        phase: 'idle',
        live: null,
        pass: 0,
        notice: 'The take ended before any notes were due, so there is nothing to score.',
      })
      return
    }
    savedRef.current = take.report && take.audioSamples > 0 ? take : null
    savedTitle.current = playerRef.current.title
    // Colour the notes in the tab.
    const marks = new Map<alphaTab.model.Note, Mark>()
    for (const [tabNote, grade] of shown.grades) {
      markedRef.current.set(tabNote, grade as Mark)
      marks.set(tabNote, grade as Mark)
    }
    paintMarked()
    layerRef.current?.set(marks)
    // Drawing the score again also puts the marks back in place.
    if (api?.score && shown.grades.size > 0) api.render()
    setState((s) => ({
      ...s,
      phase: 'results',
      live: null,
      pass: 0,
      marked: shown.grades.size > 0,
      result: shown.result,
      canSave: savedRef.current !== null,
      passes: take.looping && outcome ? [...s.passes, outcome.result.summary.accuracy] : s.passes,
    }))

    const run = trainerRef.current
    if (!run.running) return
    if (take.userStopped || !outcome) {
      endTrainer(null)
      return
    }
    const summary = outcome.result.summary
    const trainer = loadPracticeSettings().trainer
    const result = trainerOutcome(take.speed, summary.accuracy, trainer)
    const drill = run.drill
    if (result.finished && drill && drill.index + 1 < drill.passages.length) {
      // On to the next passage of your mistakes, from its own tempo.
      const done = drill.passages[drill.index]
      const next = drill.passages[++drill.index]
      const range = nextPassage(next)
      if (!range) {
        endTrainer(null)
        return
      }
      run.range = range
      run.round = 1
      const status = `${capital(passageName(done))} passed at the written tempo. Next, ${passageName(next)} from ${percent(next.speed)}.`
      run.timer = window.setTimeout(() => {
        run.timer = null
        void startRef.current('practice', true)
      }, TRAINER_PAUSE_MS)
      setState((s) => ({ ...s, trainer: { ...s.trainer, running: true, round: 1, status, focus: drillFocus(drill) } }))
      return
    }
    if (result.finished) {
      endTrainer(
        drill
          ? `Your mistakes are done: ${listNames(drill.passages)} passed at the written tempo.`
          : `Trainer finished: you passed at ${percent(take.speed)} of the written tempo.`,
      )
      return
    }
    if (result.nextSpeed !== take.speed) optionsRef.current.setSpeed(result.nextSpeed)
    const status = result.passed
      ? `Round ${run.round} passed. Next round at ${percent(result.nextSpeed)} tempo.`
      : `Round ${run.round}: ${percent(summary.accuracy)} is below the ${percent(trainer.threshold)} target. Same tempo again.`
    run.round++
    run.timer = window.setTimeout(() => {
      run.timer = null
      void startRef.current('practice', true)
    }, TRAINER_PAUSE_MS)
    setState((s) => ({ ...s, trainer: { ...s.trainer, running: true, round: run.round, status } }))
  }, [api, completePass, endTrainer, evaluate, nextPassage, paintMarked, patch, score, updateSettings])

  /**
   * Ends the take once playback has stopped. Scoring waits a moment first:
   * the last notes played are still on their way through the headphones and
   * the microphone, and would otherwise be reported as missed.
   */
  const finish = useCallback(() => {
    const take = takeRef.current
    if (!take || take.ending) return
    take.ending = true
    take.cleanup()
    const mic = micRef.current
    const pass = take.passes[take.passes.length - 1]
    pass.endedAt = performance.now()
    const delaySoFar = mic ? (score(take, pass, mic, false)?.latencyMs ?? 0) : 0
    take.tailTimer = window.setTimeout(() => complete(take), tailWaitMs(delaySoFar))
  }, [complete, score])

  /** With nothing to practise here the song is played, since Play was pressed. */
  const playInstead = useCallback((notice: string) => {
    clearMarks()
    layerRef.current?.clear()
    patch({ error: null, notice, result: null, phase: 'idle', passes: [], canSave: false, waitSummary: null })
    optionsRef.current.playSong()
  }, [clearMarks, patch])

  const start = useCallback(
    async (kind: TakeKind, nextRound = false) => {
      const api = apiRef.current
      if (!api?.score || takeRef.current || waitRef.current) return
      // A press of Start begins a fresh run; the trainer's own rounds carry on with theirs.
      if (!nextRound) {
        endTrainer(null)
        sittingRef.current = Date.now()
      }
      optionsRef.current.releaseLeadIn()
      const current = playerRef.current
      const lookup = api.tickCache
      const track = api.score.tracks.find((t) => t.index === current.activeTrack)
      if (!lookup || !track) {
        endTrainer(null)
        return
      }
      if (track.staves[0]?.isPercussion) {
        endTrainer(null)
        patch({ error: 'Practice mode listens for pitched notes, so it cannot score a drum track.' })
        return
      }
      // The take covers the selected bars, or runs from the start of the bar
      // at the playback position to the end; past the end, from the top.
      // Begun mid-bar, alphaTab's count-in would count on to that beat: a
      // bar of clicks plus one for each beat already gone. Later rounds of
      // the speed trainer play what round 1 played.
      const songEnd = lookup.masterBars[lookup.masterBars.length - 1]?.end ?? 0
      const selectedRange = api.playbackRange
      const selected = selectedRange && { startTick: selectedRange.startTick, endTick: selectedRange.endTick }
      const atEnd = api.tickPosition >= songEnd - 1 - POSITION_SLACK
      const range = (nextRound ? trainerRef.current.range : undefined) ?? {
        startTick: selected ? selected.startTick : atEnd ? 0 : (barStartAt(lookup, api.tickPosition) ?? 0),
        endTick: selected ? selected.endTick : songEnd,
      }
      // Read from the player itself: the trainer may have changed the speed a moment ago.
      const speed = api.playbackSpeed
      const settings = loadPracticeSettings()
      const rhythm = kind === 'practice' && settings.listen === 'rhythm'
      const expected = collectExpected(lookup, track.index, speed, range, current.pitch, { dead: rhythm })
      const timeAt = buildTimeMap(lookup)
      if (expected.filter(isScored).length === 0) {
        endTrainer(null)
        const where = selected ? 'in the selected section' : 'from the playback position on'
        const nothing = `There are no notes to score for this track ${where}`
        if (kind === 'measure') {
          patch({ error: `${nothing}.`, notice: null })
          return
        }
        playInstead(`${nothing}, so the song just plays.`)
        return
      }
      if (kind === 'practice' && !nextRound && wayRef.current === 'trainer') {
        trainerRef.current = { running: true, round: 1, timer: null, range }
        setState((s) => ({ ...s, trainer: { ...s.trainer, running: true, round: 1, status: null } }))
      }
      // With Loop on, practice goes round the section until stopped. The
      // speed trainer has rounds of its own instead.
      const looping = kind === 'practice' && current.isLooping && !trainerRef.current.running
      // A run-up into selected bars is played but not scored. Measuring the delay needs none.
      const runUp = kind === 'practice' && selected && current.countIn === 'bar' ? leadInStart(lookup, range.startTick) : null
      const playStart = runUp ?? range.startTick
      patch({
        phase: 'starting',
        kind,
        error: null,
        notice: null,
        result: null,
        live: null,
        passes: [],
        pass: looping ? 1 : 0,
        canSave: false,
        waitSummary: null,
      })
      savedRef.current = null
      clearMarks()
      const mic = micRef.current ?? (await openMic(settings.inputId))
      if (!mic) {
        endTrainer(null)
        patch({ phase: 'idle', pass: 0 })
        return
      }
      if (takeRef.current) {
        // Another take began while the microphone was opening; it keeps going.
        endTrainer(null)
        return
      }
      // The trainer may have been stopped while the microphone was opening.
      if (nextRound && !trainerRef.current.running) {
        patch({ phase: 'idle', pass: 0 })
        return
      }
      if (nextRound) {
        const status = `Round ${trainerRef.current.round} at ${percent(speed)} tempo.`
        setState((s) => ({ ...s, trainer: { ...s.trainer, status } }))
      }

      const played: DetectedNote[] = []
      const take: Take = {
        kind,
        trackIndex: track.index,
        strings: track.staves[0]?.tuning.length ?? 0,
        expected,
        runUp:
          runUp === null
            ? []
            : collectExpected(lookup, track.index, speed, { startTick: runUp, endTick: range.startTick }, current.pitch, { dead: rhythm }),
        played,
        detector: new NoteDetector(mic.sampleRate, (note) => played.push(note), { everyAttack: rhythm }),
        audio: [],
        audioSamples: 0,
        report: null,
        micStartSec: null,
        passes: [newPass(1)],
        looping,
        range,
        loopMs: (timeAt(range.endTick) - timeAt(playStart)) / speed,
        lastOutcome: null,
        speed,
        rhythm,
        sitting: sittingRef.current,
        pitch: current.pitch,
        sawPlaying: false,
        userStopped: false,
        ending: false,
        tailTimer: null,
        cleanup: () => {},
      }

      // Set the player up for the take, remembering how to put it back.
      const tracks = api.score.tracks
      api.isLooping = looping
      // Looping without a selection goes round from the starting point to the end.
      const ownRange = (looping && !selected) || runUp !== null
      if (ownRange) {
        optionsRef.current.holdRange({ range: selected })
        api.playbackRange = playbackRange({ startTick: playStart, endTick: range.endTick })
      }
      if (kind === 'measure') {
        // Only the practised track sounds, so the microphone hears exactly
        // the notes the tab expects.
        api.metronomeVolume = 0
        api.countInVolume = 0
        api.changeTrackSolo(tracks, false)
        api.changeTrackMute([track], false)
        api.changeTrackSolo([track], true)
      } else {
        api.countInVolume = 1
      }

      const span = range.endTick - playStart
      let lastTick = -1
      const onPosition = (args: { currentTime: number; currentTick: number; isSeek: boolean }) => {
        const pass = take.passes[take.passes.length - 1]
        // Back at the start of the loop: the pass just played is scored once
        // its last notes have arrived, and a new one begins.
        if (
          looping &&
          lastTick >= 0 &&
          args.currentTick < lastTick - span / 2 &&
          args.currentTick <= playStart + Math.min(960, span / 2)
        ) {
          lastTick = args.currentTick
          pass.endedAt = performance.now()
          const next = newPass(pass.number + 1)
          take.passes.push(next)
          layerRef.current?.set(new Map())
          const delay = score(take, pass, mic, false)?.latencyMs ?? 0
          pass.timer = window.setTimeout(() => completePass(take, pass), tailWaitMs(delay))
          setState((s) => ({ ...s, pass: next.number, live: null }))
          return
        }
        lastTick = args.currentTick
        if (args.isSeek) {
          // Jumping to another place mid-take (a click on the tab) would
          // leave everything in between counted as missed, so the take ends.
          if (pass.anchors.length > 0 || take.passes.length > 1) {
            take.userStopped = true
            api.pause()
            finish()
          }
          return
        }
        // Played on past the end of a loop, which the player then sends back.
        if (looping && args.currentTick > range.endTick + 480) return
        if (args.currentTick <= playStart) return
        pass.anchors.push(performance.now() - args.currentTime)
        if (args.currentTime > pass.reachedMs) pass.reachedMs = args.currentTime
      }
      const onState = (args: { state: number }) => {
        if (args.state === alphaTab.synth.PlayerState.Playing) take.sawPlaying = true
        else if (take.sawPlaying) finish()
      }
      // alphaTab reports "finished" at every turn of a loop as well.
      const onFinished = () => {
        if (!looping) finish()
      }
      const timer = window.setInterval(() => {
        const live = score(take, take.passes[take.passes.length - 1], mic, false)
        if (!live) return
        const hit = live.results.filter((r) => r.offsetMs !== null).length
        const total = live.results.filter((r) => r.grade !== 'unscored').length
        patch({ live: { hit, total, heard: played.length } })
        // Marks wait until the delay is known; before that the grades are guesses.
        if (kind !== 'practice' || live.latencySource === 'none') return
        if (!loadPracticeSettings().liveMarks) return
        const marks = new Map<alphaTab.model.Note, Mark>()
        live.expected.forEach((note, index) => {
          const grade = live.results[index].grade
          if (grade === 'unscored') return
          // A note that comes round again (a repeat) shows its latest result.
          for (const tabNote of note.notes) marks.set(tabNote, grade)
        })
        layerRef.current?.set(marks)
      }, 250)

      take.cleanup = () => {
        window.clearInterval(timer)
        api.playerPositionChanged.off(onPosition)
        api.playerStateChanged.off(onState)
        api.playerFinished.off(onFinished)
        const now = playerRef.current
        api.isLooping = now.isLooping
        if (ownRange) {
          optionsRef.current.holdRange(null)
          api.playbackRange = selected ? playbackRange(selected) : null
        }
        if (runUp !== null && selected) {
          // Stopped in the run-up, the player goes back to the beat it was on, outside the selection.
          const settle = () => {
            if (takeRef.current && takeRef.current !== take) return
            if (apiRef.current === api && api.tickPosition < selected.startTick) api.tickPosition = selected.startTick
          }
          if (api.playerState === alphaTab.synth.PlayerState.Playing) void paused(api).then(settle)
          else settle()
        }
        api.metronomeVolume = now.metronome ? 1 : 0
        api.countInVolume = now.countIn === 'off' ? 0 : 1
        if (kind === 'measure' && api.score) {
          const pick = (flag: 'muted' | 'solo') =>
            api.score!.tracks.filter((t) => now.tracks.find((info) => info.index === t.index)?.[flag])
          api.changeTrackSolo(api.score.tracks, false)
          const solo = pick('solo')
          const muted = pick('muted')
          if (solo.length > 0) api.changeTrackSolo(solo, true)
          if (muted.length > 0) api.changeTrackMute(muted, true)
        }
      }

      // Paused if playing, not stopped: a stop would first send the player
      // back to the song's start, showing it there for a moment.
      const moved = moveAndDraw(api, playStart)
      takeRef.current = take
      patch({ phase: 'recording' })
      // Played only once the cursor is drawn at the start: alphaTab draws it
      // a frame after the move, and drawn while playing (the count-in) it
      // would glide off through the first beat before the song begins.
      await moved
      if (takeRef.current !== take || take.ending) return
      api.playerPositionChanged.on(onPosition)
      api.playerStateChanged.on(onState)
      api.playerFinished.on(onFinished)
      api.play()
    },
    [clearMarks, completePass, endTrainer, finish, openMic, patch, playInstead, score],
  )
  useEffect(() => {
    startRef.current = start
  }, [start])

  /** Ends a go in wait mode, showing how it went unless it was called off. */
  const endWait = useCallback(
    (show: boolean) => {
      waitRequest.current++
      const run = waitRef.current
      waitRef.current = null
      if (!run) {
        if (waitStarting.current) {
          waitStarting.current = false
          patch({ phase: 'idle', live: null })
        }
        return
      }
      const summary = run.follower.summary()
      if (!show) layerRef.current?.clear()
      patch({ phase: 'idle', wait: null, live: null, waitSummary: show && summary.notes > 0 ? summary : null })
    },
    [patch],
  )

  /** Shows what wait mode just got past: the marks, the cursor and the panel. */
  const showWaitStep = useCallback((
    run: WaitRun,
    api: alphaTab.AlphaTabApi,
    passed: { target: WaitNote; outcome: WaitOutcome }[],
    before: WaitNote | null,
    wrongBefore: number | 'chord' | null,
  ) => {
    const { follower } = run
    if (passed.length === 0 && wrongBefore === follower.wrong) return
    const passes = follower.summary().passes
    // Round again: only what has been played this time through keeps its mark.
    const shown = passes !== run.passesShown ? passed.slice(passed.length - Math.min(follower.index, passed.length)) : passed
    if (passes !== run.passesShown && !follower.finished) run.marks.clear()
    run.passesShown = passes
    for (const { target, outcome } of follower.finished ? passed : shown) {
      for (const note of target.notes) run.marks.set(note, WAIT_MARK[outcome])
    }
    // A note that comes round again in a repeat loses its old mark as it comes up.
    for (const note of follower.current?.notes ?? []) run.marks.delete(note)
    if (passed.length > 0) layerRef.current?.set(run.marks)
    const now = follower.current
    if (!now) {
      endWait(true)
      return
    }
    if (passed.length > 0) {
      api.tickPosition = now.tick
      if (now.bar !== before?.bar) optionsRef.current.reveal()
    }
    patch({
      live: { hit: follower.index, total: follower.targets.length, heard: 0 },
      wait: {
        index: follower.index,
        total: follower.targets.length,
        bar: now.bar,
        wrong: follower.wrong,
        passes,
      },
    })
  }, [endWait, patch])

  /** Brings the cursor, the marks and the panel up to what wait mode has heard. */
  const syncWait = useCallback(
    (run: WaitRun) => {
      const api = apiRef.current
      if (waitRef.current !== run || !api) return
      const { follower } = run
      const before = follower.current
      const wrongBefore = follower.wrong
      const passed = follower.settle(run.fed / run.sampleRate)
      showWaitStep(run, api, passed, before, wrongBefore)
    },
    [showWaitStep],
  )
  useEffect(() => {
    syncWaitRef.current = syncWait
  })

  /** Starts wait mode at the selected bars, or at the bar the position is in. */
  const startWait = useCallback(async () => {
    const api = apiRef.current
    if (!api?.score || takeRef.current || waitRef.current) return
    optionsRef.current.releaseLeadIn()
    endTrainer(null)
    const current = playerRef.current
    const lookup = api.tickCache
    const track = api.score.tracks.find((t) => t.index === current.activeTrack)
    if (!lookup || !track) return
    if (track.staves[0]?.isPercussion) {
      patch({ error: 'Wait mode listens for pitched notes, so it cannot follow a drum track.' })
      return
    }
    const songEnd = lookup.masterBars[lookup.masterBars.length - 1]?.end ?? 0
    const selected = api.playbackRange
    const atEnd = api.tickPosition >= songEnd - 1 - POSITION_SLACK
    const range = {
      startTick: selected ? selected.startTick : atEnd ? 0 : (barStartAt(lookup, api.tickPosition) ?? 0),
      endTick: selected ? selected.endTick : songEnd,
    }
    const targets = collectExpected(lookup, track.index, 1, range, current.pitch)
      .filter(isScored)
      .map((note) => waitNote(note, current.pitch))
    if (targets.length === 0) {
      playInstead('There are no notes to wait for on this track from here, so the song just plays.')
      return
    }
    const request = ++waitRequest.current
    waitStarting.current = true
    patch({ phase: 'starting', kind: 'practice', error: null, notice: null, result: null, live: null, passes: [], pass: 0, canSave: false, waitSummary: null })
    savedRef.current = null
    clearMarks()
    const mic = micRef.current ?? (await openMic(loadPracticeSettings().inputId))
    if (request !== waitRequest.current) return
    if (!mic) {
      waitStarting.current = false
      patch({ phase: 'idle' })
      return
    }
    await moveAndDraw(api, targets[0].tick)
    if (request !== waitRequest.current || takeRef.current) return
    waitStarting.current = false
    optionsRef.current.reveal()
    const follower = new WaitFollower(targets, current.isLooping)
    const run: WaitRun = {
      follower,
      detector: new NoteDetector(mic.sampleRate, (note) => follower.hear(note)),
      fed: 0,
      sampleRate: mic.sampleRate,
      trackIndex: track.index,
      pitch: current.pitch,
      marks: new Map(),
      passesShown: 0,
      score: api.score,
    }
    waitRef.current = run
    patch({
      phase: 'following',
      live: { hit: 0, total: targets.length, heard: 0 },
      wait: { index: 0, total: targets.length, bar: targets[0].bar, wrong: null, passes: 0 },
    })
  }, [clearMarks, endTrainer, openMic, patch, playInstead])

  const stop = useCallback(() => {
    if (waitRef.current || waitStarting.current) {
      endWait(true)
      return
    }
    const take = takeRef.current
    if (!take) {
      // Between two rounds of the trainer there is no take, only a round waiting to start.
      endTrainer(null)
      return
    }
    take.userStopped = true
    apiRef.current?.pause()
    finish()
  }, [endTrainer, endWait, finish])

  // Changing the tempo or the tuning mid-take would invalidate the notes expected.
  useEffect(() => {
    const take = takeRef.current
    if (take && (take.speed !== player.speed || take.pitch !== player.pitch)) stop()
  }, [player.speed, player.pitch, stop])

  // Wait mode follows one track in one tuning.
  useEffect(() => {
    const run = waitRef.current
    if (run && (run.pitch !== player.pitch || run.trackIndex !== player.activeTrack)) endWait(false)
  }, [endWait, player.activeTrack, player.pitch])

  // Another song arriving, by a dropped file say, ends a go at this one.
  useEffect(() => {
    if (!api) return
    const onLoaded = (score: alphaTab.model.Score) => {
      if (waitStarting.current || (waitRef.current && waitRef.current.score !== score)) endWait(false)
    }
    api.scoreLoaded.on(onLoaded)
    return () => api.scoreLoaded.off(onLoaded)
  }, [api, endWait])

  // An input that goes away, such as a headset unplugged, ends what was listening to it.
  useEffect(() => {
    micLostRef.current = (mic) => {
      if (micRef.current !== mic) return
      endWait(true)
      const taking = takeRef.current !== null
      if (taking) stop()
      // Nor does the speed trainer go on to its next round.
      else endTrainer(null)
      patch({ micReady: false, micOpening: false, level: 0, error: 'The audio input was disconnected.' })
      // A take being finished still reads the input's clock for a moment.
      if (!taking) {
        closeMic()
        return
      }
      window.setTimeout(() => {
        if (micRef.current === mic) closeMic()
      }, 1500)
    }
  })

  useEffect(
    () => () => {
      waitRequest.current++
      waitRef.current = null
      abortTake()
      micRequest.current++
      micRef.current?.close()
      micRef.current = null
    },
    [abortTake],
  )

  // In development, expose what the tab expects so automated checks can
  // synthesize a matching performance.
  useEffect(() => {
    if (process.env.NODE_ENV !== 'development' || !api) return
    const debug = {
      /** Notes a take would expect: the selection, or from the playback position to the end. */
      expected: (trackIndex: number, speed = 1) =>
        api.tickCache
          ? collectExpected(
              api.tickCache,
              trackIndex,
              speed,
              api.playbackRange ?? { startTick: Math.max(0, api.tickPosition - POSITION_SLACK), endTick: Number.POSITIVE_INFINITY },
              playerRef.current.pitch,
            ).map((note) => ({
              tick: note.tick,
              timeMs: note.timeMs,
              midi: note.midi,
              string: note.notes.length === 1 ? note.notes[0].string : null,
            }))
          : [],
      range: () =>
        api.playbackRange
          ? { startTick: api.playbackRange.startTick, endTick: api.playbackRange.endTick }
          : null,
      speed: () => api.playbackSpeed,
      /** The alphaTab instance itself, for checks that measure the drawn tab. */
      api: () => api,
      /** String rows and frets of the beat at the playback position, as the fretboard should show them. */
      beatNow: () => {
        const track = api.tracks[0]
        const staff = track?.staves[0]
        const found = track && api.tickCache?.findBeat(new Set([track.index]), api.tickPosition)
        if (!staff || !found) return null
        return found.beat.notes
          .map((note) => `${staff.tuning.length - note.string}:${note.fret + staff.capo}`)
          .sort()
      },
    }
    ;(window as unknown as { __riffmaster?: typeof debug }).__riffmaster = debug
  }, [api])

  const actions = useMemo(
    () => ({
      openPanel: () => {
        patch({ open: true, error: null, notice: null })
        if (!micRef.current) void openMic(loadPracticeSettings().inputId)
      },
      closePanel: () => {
        if (takeRef.current) apiRef.current?.pause()
        abortTake()
        endWait(false)
        closeMic()
        clearMarks()
        patch({
          open: false,
          micReady: false,
          micOpening: false,
          level: 0,
          phase: 'idle',
          result: null,
          live: null,
          pass: 0,
          passes: [],
          wait: null,
          waitSummary: null,
        })
      },
      /** Tries again after the microphone was refused, missing or disconnected. */
      retryMic: () => {
        if (takeRef.current) return
        patch({ error: null })
        void openMic(loadPracticeSettings().inputId)
      },
      selectInput: (id: string) => {
        if (takeRef.current) return
        void openMic(id)
      },
      /** `keep` remembers the choice for the next visit. */
      setWay: (way: PracticeWay, keep = true) => {
        wayRef.current = way
        if (keep) {
          updateSettings((s) => {
            s.way = way
          })
        }
        endTrainer(null)
        patch({ way })
      },
      setMode: (mode: CalibrationMode) => {
        updateSettings((s) => {
          s.mode = mode
        })
        patch({ mode })
      },
      setLiveMarks: (liveMarks: boolean) => {
        updateSettings((s) => {
          s.liveMarks = liveMarks
        })
        patch({ liveMarks })
        if (!liveMarks && takeRef.current) layerRef.current?.clear()
      },
      setLeeway: (leeway: TimingLeeway) => {
        updateSettings((s) => {
          s.leeway = leeway
        })
        patch({ leeway })
      },
      setListen: (listen: ListenFor) => {
        updateSettings((s) => {
          s.listen = listen
        })
        patch({ listen })
      },
      /**
       * Practises the bars that keep going wrong: each passage with the speed
       * trainer, from its own tempo up to the written one, then the next.
       */
      practiseMistakes: (passages: MistakePassage[]) => {
        if (passages.length === 0 || takeRef.current || waitRef.current || waitStarting.current) return
        endTrainer(null)
        sittingRef.current = Date.now()
        const drill = { passages, index: 0 }
        const range = nextPassage(passages[0])
        if (!range) return
        trainerRef.current = { running: true, round: 1, timer: null, range, drill }
        setState((s) => ({ ...s, trainer: { ...s.trainer, running: true, round: 1, status: null, focus: drillFocus(drill) } }))
        void start('practice', true)
      },
      setTrainer: (change: Partial<TrainerSettings>) => {
        const settings = updateSettings((s) => {
          s.trainer = { ...s.trainer, ...change }
        })
        setState((s) => ({ ...s, trainer: { ...s.trainer, ...settings.trainer } }))
      },
      /** Starts what `way` says. */
      start: () => void (wayRef.current === 'wait' ? startWait() : start('practice')),
      /** Moves wait mode past a note the microphone will not catch. */
      skipWaitNote: () => {
        const run = waitRef.current
        const api = apiRef.current
        if (!run || !api) return
        const before = run.follower.current
        const wrong = run.follower.wrong
        const passed = run.follower.skip(run.fed / run.sampleRate)
        if (passed) showWaitStep(run, api, [passed], before, wrong)
      },
      measure: () => void start('measure'),
      stop,
      dismissResult: () => {
        clearMarks()
        layerRef.current?.clear()
        patch({ phase: 'idle', result: null, waitSummary: null })
      },
      /** Downloads the last take: its recording, with what was expected and heard inside. */
      saveTake: () => {
        const take = savedRef.current
        if (!take?.report) return
        const now = new Date()
        const report = { app: 'RiffMaster', savedAt: now.toISOString(), ...take.report() }
        const sampleRate = micRef.current?.sampleRate ?? (report as { sampleRate?: number }).sampleRate ?? 48000
        downloadFile(takeFileName(savedTitle.current, now), encodeTake(take.audio, sampleRate, report), 'audio/wav')
      },
      /** What the last take expected and heard, note by note; null when no take is held. */
      takeDetails: (): TakeDetails | null => {
        const take = savedRef.current
        const report = take?.report ? readTakeReport(take.report()) : null
        return take && report ? describeTake(report, inputLevel(take.audio)) : null
      },
    }),
    [abortTake, clearMarks, closeMic, endTrainer, endWait, nextPassage, openMic, patch, showWaitStep, start, startWait, stop, updateSettings],
  )

  return { state, actions }
}

export type PracticeActions = ReturnType<typeof usePractice>['actions']
