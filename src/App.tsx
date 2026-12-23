import * as alphaTab from '@coderline/alphatab'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { DrillDialog } from './components/DrillDialog'
import { EditorPanel } from './components/EditorPanel'
import { ExerciseDialog } from './components/ExerciseDialog'
import { ChordSwapDialog } from './components/ChordSwapDialog'
import { FindNoteDialog } from './components/FindNoteDialog'
import { FindOnlineDialog } from './components/FindOnlineDialog'
import { GuitarSetupPicker } from './components/GuitarSetupPicker'
import { SoundSettings } from './components/SoundSettings'
import { SongListsDialog } from './components/SongListsDialog'
import { addToList, allLists, cleanListName, deleteList, type ListChanges, moveInList, removeFromList, renameList, songsInList } from './library/lists'
import { practiceStreak, progressBySong, songProgress, weekMinutes } from './practice/progress'
import type { PracticeWay } from './practice/deviceSettings'
import { useListenBack } from './practice/useListenBack'
import { ChoiceDialog, FormDialog } from './components/FormDialog'
import { Fretboard } from './components/Fretboard'
import { ChordStrip } from './components/ChordStrip'
import { Icon } from './components/Icon'
import { MixPresets } from './components/MixPresets'
import { type LibraryKind, LibraryView } from './components/LibraryView'
import { NewTabDialog } from './components/NewTabDialog'
import { PedalDialog } from './components/PedalDialog'
import { ShortcutsDialog } from './components/ShortcutsDialog'
import { ZoomControl } from './components/ZoomControl'
import { BackupDialog } from './components/BackupDialog'
import { RecordingControls } from './components/RecordingControls'
import { RecordingDialog } from './components/RecordingDialog'
import { PlanBar } from './components/PlanBar'
import { PlanCard } from './components/PlanCard'
import { PracticePanel } from './components/PracticePanel'
import { SectionList } from './components/SectionList'
import { Seek } from './components/Seek'
import { SyncButton } from './components/SyncButton'
import { ThemeToggle } from './components/ThemeToggle'
import { TrackList } from './components/TrackList'
import { type PlayButton, Transport } from './components/Transport'
import { TunerPanel } from './components/TunerPanel'
import { TuningPicker } from './components/TuningPicker'
import { isAppleTouch, preferPlayback } from './lib/audioSession'
import { onFilesOpened, receiveShared, takeSharedBatch } from './lib/incoming'
import { clampSpeed, SPEED_STEP } from './lib/format'
import { isControlKey, keyLabel, loadPedalKeys, nextSection, pedalKeyAction, type PedalKeys, previousSection, savePedalKeys } from './lib/pedal'
import { type Shortcut, shortcutFor, TAKE_OWNS } from './lib/shortcuts'
import { type CountIn, loadPrefs, MAX_VOLUME, savePrefs } from './lib/prefs'
import { sectionAtBar } from './lib/sections'
import { useWakeLock } from './lib/wakeLock'
import { useEditor } from './editor/useEditor'
import { buildExercise, EXERCISES, initialValues } from './exercises/catalogue'
import { buildDrill, type DrillChoices, drillOptions, type DrillOptions } from './exercises/drill'
import { useFingering } from './fingering/useFingering'
import {
  addSong,
  addTake,
  recordedTakes,
  saveRecording,
  saveSongLists,
  clearTakes,
  hasOriginal,
  listTakes,
  openSong,
  restoreOriginal,
  saveEditedSong,
  saveSongPitch,
  saveSongSettings,
} from './library/db'
import type { RecordingSettings, Song, SongSettings, TakeRecord } from './library/types'
import { useRecording } from './recording/useRecording'
import { MAX_RECORDING_VOLUME } from './recording/settings'
import { useLibrary } from './library/useLibrary'
import { completedSteps, type PlanStep } from './plan/plan'
import { usePlan } from './plan/usePlan'
import { routinePlanSteps } from './routines/routine'
import { useChosenRoutine } from './routines/useChosenRoutine'
import { SIDEWAYS, usePlayer } from './player/usePlayer'
import { builtInMixes, captureMix, cleanMixes, keepMix, MAX_MIX_NAME, type MixChange, type MixState, type SavedMix, savedChoices } from './player/mixes'
import { notedBarCounts } from './player/songSize'
import { useSwipePanel } from './components/useSwipePanel'
import { usePinchZoom } from './player/usePinchZoom'
import { type NewRecording, type NewTake, usePractice } from './practice/usePractice'
import { startSync } from './sync/sync'
import { useTuner } from './tuner/useTuner'

const ACCEPTED = '.gp,.gp3,.gp4,.gp5,.gpx,.musicxml,.mxl,.xml,.capx'

/**
 * iPhones and iPads grey out files whose type they do not know, which
 * includes every Guitar Pro format, so there the picker shows all files.
 * Files are checked when they are added either way.
 */
const PICKER_ACCEPT = isAppleTouch() ? undefined : ACCEPTED

function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target instanceof HTMLTextAreaElement || target.isContentEditable) return true
  if (target instanceof HTMLSelectElement) return true
  return target instanceof HTMLInputElement && target.type !== 'range'
}

/** Whether keys typed here are text, which a pedal key must not take away. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target instanceof HTMLTextAreaElement || target.isContentEditable) return true
  return target instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button', 'file'].includes(target.type)
}

// Narrow screens, and phones held sideways, which are wide but short.
const narrowScreen = '(max-width: 800px), (max-height: 500px)'
/** A phone held sideways, but not a window that is merely small. */
const sidewaysScreen = '(max-height: 500px) and (min-width: 560px)'
/** Room for the controls in full, or else for all of them with their names under the icons. */
const wideControls = '(min-width: 1280px) and (min-height: 500.02px)'
const mediumControls = '(min-width: 700px) and (min-height: 500.02px)'

/** Whether a media query currently matches, following changes. */
function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const media = window.matchMedia(query)
      media.addEventListener('change', notify)
      return () => media.removeEventListener('change', notify)
    },
    () => window.matchMedia(query).matches,
  )
}


const PLAY_LABELS: Record<PracticeWay, string> = {
  score: 'Start practice',
  trainer: 'Start speed trainer',
  wait: 'Start wait mode',
}

export default function App() {
  const { state, actions, api, scoreRef, viewportRef, picking } = usePlayer()
  const library = useLibrary()
  /** The song open in the player, or null while the library is showing. */
  const [songId, setSongId] = useState<string | null>(null)
  /** The recording settings of the song as it was opened; the recording hook keeps them from there. */
  const [openedRecording, setOpenedRecording] = useState<RecordingSettings | undefined>(undefined)
  /** Mixes saved with the song open. */
  const [mixes, setMixes] = useState<SavedMix[]>([])
  const [savingMix, setSavingMix] = useState(false)
  const plan = usePlan(library.songs)
  const refreshPlan = plan.refresh
  /** A routine followed instead of today's plan, chosen on this device. */
  const [routineId, setRoutineId] = useChosenRoutine()
  const routine = library.routines.find((item) => item.id === routineId) ?? null
  const routineSteps = useMemo(() => (routine ? routinePlanSteps(routine, library.songs ?? []) : null), [routine, library.songs])
  const routineDone = useMemo(
    () => (routineSteps ? completedSteps(routineSteps, plan.takes, library.songs ?? [], plan.now) : null),
    [routineSteps, plan.takes, library.songs, plan.now],
  )
  /** The steps being followed: the routine's, or today's plan's. */
  const steps = routineSteps ?? plan.steps
  const stepsDone = routineDone ?? plan.done
  /** The step of today's plan, or of the routine, being practised, if any. */
  const [planStepId, setPlanStepId] = useState<string | null>(null)
  /**
   * The song's own tempo and track while a plan step has set others: a step
   * must not change what the song opens with next time. Each is let go for
   * good the first time the player picks another value by hand.
   */
  const [planKeeps, setPlanKeeps] = useState<{
    speed: number
    stepSpeed: number
    holdSpeed: boolean
    trackIndex: number | null
    /** The track the step opened on, known once the song is ready. */
    stepTrack: number | null
    holdTrack: boolean
  } | null>(null)
  const startingStep = useRef(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const marksRef = useRef<HTMLDivElement>(null)
  /** Practice history of the open song, oldest take first. */
  const [takes, setTakes] = useState<TakeRecord[]>([])
  const songIdRef = useRef(songId)
  useEffect(() => {
    songIdRef.current = songId
  })
  /** Takes of the open song that can be listened to. */
  const [recorded, setRecorded] = useState<Set<string>>(() => new Set())
  const onTake = useCallback((take: NewTake, recording: (() => NewRecording | null) | null) => {
    const id = songIdRef.current
    if (!id) return
    void addTake({ ...take, songId: id, at: Date.now() }).then(
      (record) => {
        if (songIdRef.current === id) setTakes((list) => [...list, record])
        void refreshPlan()
        if (!recording) return
        // Made a moment later, so the end of a pass is not held up; kept on this device only.
        window.setTimeout(() => {
          const made = recording()
          if (!made) return
          void saveRecording({ ...made, takeId: record.id, songId: id, at: record.at }).then(
            () => songIdRef.current === id && setRecorded((ids) => new Set(ids).add(record.id)),
            // Without room for it the take is still kept.
            () => {},
          )
        }, 0)
      },
      // Without storage the take is simply not remembered.
      () => {},
    )
  }, [refreshPlan])
  useEffect(() => {
    let current = true
    if (songId) void recordedTakes(songId).then((ids) => current && setRecorded(ids), () => {})
    return () => {
      current = false
    }
  }, [songId, takes])
  // Sync is optional and runs in the background; changes from other devices refresh the list.
  const refreshLibrary = library.refresh
  useEffect(() => startSync(() => void refreshLibrary()), [refreshLibrary])
  // Files opened with the installed app are added in a window of their own.
  useEffect(() => {
    const onFocus = () => void refreshLibrary()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refreshLibrary])
  /** Ends listening back at once: a take must find the player as the player left it. */
  const stopListeningNow = useRef<() => void>(() => {})
  const practice = usePractice(api, state, marksRef, {
    setSpeed: actions.setSpeed,
    onTake,
    playSong: actions.playPause,
    releaseLeadIn: () => {
      stopListeningNow.current()
      actions.releaseLeadIn()
    },
    reveal: actions.revealPosition,
    holdRange: actions.holdRange,
    selectBars: (first, last) => actions.selectBars(first, last, false),
  })
  const editLayerRef = useRef<HTMLDivElement>(null)
  /** Whether the open song was edited and saved, so its first version can be restored. */
  const [hasOriginalFile, setHasOriginalFile] = useState(false)
  const onSave = useCallback(async (data: ArrayBuffer, info: { title: string; artist: string }) => {
    const id = songIdRef.current
    if (!id) return false
    try {
      const saved = await saveEditedSong(id, data, info)
      if (saved && songIdRef.current === id) setHasOriginalFile(true)
      return saved !== null
    } catch {
      return false
    }
  }, [])
  const editor = useEditor(api, state, actions, editLayerRef, scoreRef, { onSave })
  /** Opens the editor once the song being loaded is ready, for a tab that was just created. */
  const editAfterLoad = useRef(false)
  /** What to do once the question about unsaved edits has been answered. */
  const [leaving, setLeaving] = useState<{ then: () => void } | null>(null)
  const [newTabOpen, setNewTabOpen] = useState(false)
  const [exercisesOpen, setExercisesOpen] = useState(false)
  const [findNoteOpen, setFindNoteOpen] = useState(false)
  const [chordSwapOpen, setChordSwapOpen] = useState(false)
  const [findOnlineOpen, setFindOnlineOpen] = useState(false)
  /** The list the library shows; the song whose lists are being changed; the list being renamed. */
  const [libraryList, setLibraryList] = useState<string | null>(null)
  /** Whether the library shows songs, exercises or both. */
  const [libraryKind, setLibraryKind] = useState<LibraryKind>('all')
  const [listsFor, setListsFor] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  /** Songs being played through in a list's order. */
  const [playlist, setPlaylist] = useState<{ name: string; ids: string[] } | null>(null)
  /** While lists are being saved, their buttons wait, as they work from the library as it was. */
  const [listSaving, setListSaving] = useState(false)
  const [pedalOpen, setPedalOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [lineUpOpen, setLineUpOpen] = useState(false)
  /** The backup dialog, with a backup file to restore if one was dropped on the app; false when closed. */
  const [backup, setBackup] = useState<{ file: File | null } | false>(false)
  const [pedalKeys, setPedalKeys] = useState<PedalKeys>(loadPedalKeys)
  /** The passage a drill is being made from. */
  const [drillSource, setDrillSource] = useState<{ first: number; last: number; options: DrillOptions } | null>(null)
  const editorDirty = editor.state.dirty
  /** Runs `then` straight away, or after asking what to do with unsaved edits. */
  const guardEdits = useCallback(
    (then: () => void) => {
      if (editorDirty) setLeaving({ then })
      else then()
    },
    [editorDirty],
  )
  const activeTrack = state.tracks.find((track) => track.index === state.activeTrack)
  // The tuning the guitar needs to play along: the track's, shifted with the song.
  const writtenTuning = activeTrack?.tuning
  const guitarTuning = useMemo(
    () => (writtenTuning ?? []).map((midi) => midi + state.pitch),
    [writtenTuning, state.pitch],
  )
  const tuner = useTuner(guitarTuning)
  const [fretboardOpen, setFretboardOpen] = useState(() => loadPrefs().showFretboard)
  const [chordsOpen, setChordsOpen] = useState(() => loadPrefs().showChords)
  const [volumesShown, setVolumesShown] = useState(() => loadPrefs().showVolumes)
  // The panel beside the tab on a wide screen, and the parts of it that fold.
  const [sidebarShown, setSidebarShown] = useState(() => loadPrefs().showSidebar)
  const [sectionsShown, setSectionsShown] = useState(() => loadPrefs().showSections)
  const [trackListShown, setTrackListShown] = useState(() => loadPrefs().showTrackList)
  /** Whether the first track was in sight when the Tracks heading was pressed. */
  const trackSightAtPress = useRef<boolean | null>(null)
  const [fingeringOn, setFingeringOn] = useState(() => loadPrefs().showFingering)
  const fingersRef = useRef<HTMLDivElement>(null)
  const fingerings = useFingering(api, fingersRef, fingeringOn && songId !== null)
  const trackTakes = useMemo(
    () => takes.filter((take) => take.trackIndex === state.activeTrack),
    [takes, state.activeTrack],
  )
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  /** Notices closed by hand. They come back after a reload if their cause remains. */
  const [closed, setClosed] = useState<Set<string>>(() => new Set())
  const close = (notice: string) => setClosed((set) => new Set(set).add(notice))
  const closeButton = (notice: string) => (
    <button type="button" className="icon-button" aria-label="Dismiss" onClick={() => close(notice)}>
      <Icon name="close" />
    </button>
  )
  const [tracksOpen, setTracksOpen] = useState(false)
  const narrow = useMediaQuery(narrowScreen)
  const roomForNames = useMediaQuery(wideControls)
  const roomForAll = useMediaQuery(mediumControls)
  /** A phone held sideways has room for the position in the top bar only. */
  const seekAbove = useMediaQuery(sidewaysScreen)
  const sideways = useMediaQuery(SIDEWAYS)
  const inPlayer = songId !== null
  // The screen stays on while a song is open.
  useWakeLock(inPlayer)
  const ready = inPlayer && state.status === 'ready' && !state.loadFailed
  usePinchZoom(api, viewportRef, scoreRef, state.zoom, actions.setZoom, ready)
  if (planKeeps && ready) {
    const stepTrack = planKeeps.stepTrack ?? state.activeTrack
    const holdSpeed = planKeeps.holdSpeed && state.speed === planKeeps.stepSpeed
    const holdTrack = planKeeps.holdTrack && state.activeTrack === stepTrack
    if (stepTrack !== planKeeps.stepTrack || holdSpeed !== planKeeps.holdSpeed || holdTrack !== planKeeps.holdTrack) {
      setPlanKeeps({ ...planKeeps, stepTrack, holdSpeed, holdTrack })
    }
  }

  // Per-song choices are saved shortly after they change. The pending save
  // is written at once when leaving the song or the page, so a quick exit
  // does not lose it.
  const pendingSave = useRef<{ id: string; json: string; timer: number } | null>(null)
  const flushSave = useCallback(() => {
    const pending = pendingSave.current
    if (!pending) return
    pendingSave.current = null
    window.clearTimeout(pending.timer)
    void saveSongSettings(pending.id, JSON.parse(pending.json) as SongSettings)
  }, [])

  const leavePractice = useRef<() => void>(() => {})
  const openNow = useCallback(
    async (song: Song, edit = false, step?: PlanStep): Promise<boolean> => {
      // A choice made a moment ago belongs to the song being left.
      flushSave()
      const stored = await openSong(song.id)
      if (!stored) {
        setNotice(`"${song.title}" is no longer in the library.`)
        void library.refresh()
        return false
      }
      // A take still running, or waiting to be scored, is of the song being left.
      leavePractice.current()
      setNotice(null)
      setPlanStepId(step?.id ?? null)
      setPlanKeeps(
        step
          ? {
              speed: stored.song.settings.speed,
              stepSpeed: clampSpeed(step.speed ?? stored.song.settings.speed),
              holdSpeed: true,
              trackIndex: stored.song.settings.trackIndex,
              stepTrack: null,
              holdTrack: true,
            }
          : null,
      )
      editor.actions.close()
      editor.actions.reset()
      editAfterLoad.current = edit
      setOpenedRecording(stored.song.settings.recording)
      setMixes(cleanMixes(stored.song.settings.mixes, MAX_VOLUME, MAX_RECORDING_VOLUME))
      setSongId(stored.song.id)
      setTakes([])
      setHasOriginalFile(false)
      void listTakes(stored.song.id).then(setTakes, () => {})
      void hasOriginal(stored.song.id).then(
        (kept) => songIdRef.current === stored.song.id && setHasOriginalFile(kept),
        () => {},
      )
      const settings = {
        ...stored.song.settings,
        ...(step && step.trackIndex !== null && { trackIndex: step.trackIndex }),
        ...(step && step.speed !== null && { speed: step.speed }),
      }
      actions.load(stored.data, settings, step?.bars && { ...step.bars, firstPlayed: step.kind === 'new' })
      return true
    },
    [actions, editor.actions, flushSave, library],
  )
  const open = useCallback(
    (song: Song, edit = false) => guardEdits(() => void openNow(song, edit)),
    [guardEdits, openNow],
  )
  /** Whether the tab is shown re-fretted for the player's capo or strings, which the editor must not save. */
  const setupOn = Object.keys(state.setups).length > 0
  useEffect(() => {
    if (!editAfterLoad.current || !ready) return
    editAfterLoad.current = false
    // Only new tabs open for editing, and they have no setup; should one have, the tab stays as shown.
    if (!setupOn) editor.actions.open()
  }, [editor.actions, ready, setupOn])

  const addFiles = useCallback(
    async (files: File[]) => {
      // A backup goes to restoring rather than in among the tabs.
      const backupFile = files.find((file) => /\.zip$/i.test(file.name))
      if (backupFile) {
        setBackup({ file: backupFile })
        files = files.filter((file) => file !== backupFile)
      }
      if (files.length === 0) return null
      setBusy(true)
      const result = await library.addFiles(files)
      setBusy(false)
      const problems = [
        result.failed.length > 0
          ? `Could not open ${result.failed.join(', ')}. The file may be damaged or in a format that is not supported.`
          : '',
        result.storageError ? `A file could not be saved in this browser's storage (${result.storageError}).` : '',
      ].filter(Boolean)
      setNotice(problems.length > 0 ? problems.join(' ') : null)
      // A single new file opens straight away; several just land in the list.
      if (files.length === 1 && result.added.length === 1) open(result.added[0])
      return result
    },
    [library, open],
  )

  const leaveSong = useCallback(() => {
    flushSave()
    if (practice.state.open) practice.actions.closePanel()
    if (tuner.state.open) tuner.actions.close()
    editor.actions.close()
    editor.actions.reset()
    actions.stop()
    setSongId(null)
    setPlanStepId(null)
    setPlanKeeps(null)
    setTakes([])
    setTracksOpen(false)
    void library.refresh()
  }, [actions, editor.actions, flushSave, library, practice.actions, practice.state.open, tuner.actions, tuner.state.open])
  const backToLibrary = useCallback(() => guardEdits(leaveSong), [guardEdits, leaveSong])

  // A song that could not be opened leaves the player holding the one before
  // it, which must not be practised or saved under the new song's name.
  const leaveFailedSong = useRef(leaveSong)
  useEffect(() => {
    leaveFailedSong.current = leaveSong
  })
  useEffect(() => {
    if (!state.loadFailed || !songIdRef.current) return
    leaveFailedSong.current()
    setNotice('This file could not be opened. It may be damaged or in a format that is not supported.')
  }, [state.loadFailed])

  // Sizes are noted from what is saved, not from edits that may yet be discarded.
  const savedBars = ready && !editor.state.dirty ? api?.score?.masterBars.length : undefined
  const noteSongSize = plan.noteSongSize
  const trackCount = state.tracks.length
  // Also how many bars of each track have notes, so a song's progress counts the bars not played yet.
  const savedScore = savedBars ? api?.score : undefined
  useEffect(() => {
    const score = savedScore
    if (!songId || !savedBars || !score) return
    const noted = notedBarCounts(score)
    noteSongSize(songId, savedBars, trackCount, noted)
  }, [noteSongSize, savedBars, savedScore, songId, trackCount])
  const libraryProgress = useMemo(() => progressBySong(plan.takes, plan.sizes), [plan.takes, plan.sizes])
  const practiceSummary = useMemo(
    () => ({ streak: practiceStreak(plan.takes, plan.now), minutes: weekMinutes(plan.takes, plan.now) }),
    [plan.takes, plan.now],
  )
  const trackProgress = useMemo(
    () => (songId ? songProgress(trackTakes, plan.sizes[songId], state.activeTrack) : null),
    [plan.sizes, songId, state.activeTrack, trackTakes],
  )

  const restoreOriginalFile = useCallback(async () => {
    const id = songIdRef.current
    if (!id) return
    try {
      const data = await restoreOriginal(id, (file) => {
        const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(file))
        return { title: score.title.trim() || 'Untitled', artist: score.artist.trim() }
      })
      if (!data || songIdRef.current !== id) return
      setHasOriginalFile(false)
      editor.actions.reset()
      actions.load(data, {
        speed: state.speed,
        trackIndex: state.activeTrack,
        mutedTracks: [],
        soloTracks: [],
        volumes: {},
        pitch: state.pitch,
      })
    } catch {
      setNotice('The original file could not be restored.')
    }
  }, [actions, editor.actions, state.activeTrack, state.pitch, state.speed])

  // The speed trainer keeps hold of playback between its rounds as well.
  const listen = useListenBack(api, {
    masterVolume: state.masterVolume,
    speed: state.speed,
    metronome: state.metronome,
    countIn: state.countIn !== 'off',
    isLooping: state.isLooping,
    pitch: state.pitch,
  })
  useEffect(() => {
    stopListeningNow.current = listen.actions.stop
  })
  const practiceBusy =
    practice.state.phase === 'recording' ||
    practice.state.phase === 'following' ||
    practice.state.phase === 'starting' ||
    practice.state.trainer.running
  useEffect(() => {
    leavePractice.current = () => {
      if (practiceBusy) practice.actions.closePanel()
    }
  })
  // Practice, editing, another song or track, or closing the panel take the player over.
  const listeningTo = listen.state.takeId
  const stopListening = listen.actions.stop
  useEffect(() => {
    if (listeningTo && (practiceBusy || !ready || editor.state.active || !practice.state.open)) stopListening()
  }, [editor.state.active, listeningTo, practice.state.open, practiceBusy, ready, stopListening])
  useEffect(() => stopListening, [songId, state.activeTrack, stopListening])
  // A click on the tab then only moves the position: the take or listening goes its own way.
  const othersPlaying = practiceBusy || listeningTo !== null || editor.state.active
  const setOthersPlaying = actions.setOthersPlaying
  useEffect(() => setOthersPlaying(othersPlaying), [othersPlaying, setOthersPlaying])

  // A practice take or the speed trainer under way (measuring the delay needs the panel).
  const practising = practiceBusy && (practice.state.kind === 'practice' || practice.state.trainer.running)

  // The song's own recording plays along, except where the tab holds still or another sound has the player.
  const recording = useRecording({
    api,
    songId,
    opened: openedRecording,
    playing: state.isPlaying,
    speed: state.speed,
    masterVolume: state.masterVolume,
    allowed: ready && !(practiceBusy && practice.state.way === 'wait') && !listeningTo && !editor.state.active,
    setInstrumentsMuted: actions.setInstrumentsMuted,
  })

  const settingsJson = ready
    ? JSON.stringify({
        // What the player changes by hand is kept; what a plan step set is not.
        speed: planKeeps?.holdSpeed ? planKeeps.speed : state.speed,
        trackIndex: planKeeps?.holdTrack ? planKeeps.trackIndex : state.activeTrack,
        mutedTracks: state.tracks.filter((t) => t.muted).map((t) => t.index),
        soloTracks: state.tracks.filter((t) => t.solo).map((t) => t.index),
        volumes: Object.fromEntries(
          state.tracks.filter((t) => t.volume !== 1).map((t) => [t.index, t.volume]),
        ),
        // Left out at 0, so songs saved before it existed are not rewritten.
        ...(state.pitch !== 0 && { pitch: state.pitch }),
        ...(Object.keys(state.setups).length > 0 && { setups: state.setups }),
        ...(Object.keys(state.sounds).length > 0 && { sounds: state.sounds }),
        ...(recording.state.settings && { recording: recording.state.settings }),
        ...(mixes.length > 0 && { mixes }),
      } satisfies SongSettings)
    : null
  // Mixes: what is playing now, the mixes offered for it, and setting one.
  const recordingSettings = recording.state.info ? recording.state.settings : undefined
  const mixState = useMemo<MixState>(
    () => ({
      tracks: state.tracks.map((track) => ({ ...track, tuning: track.writtenTuning })),
      shown: state.activeTrack,
      metronome: state.metronome,
      recording: recordingSettings
        ? { on: recordingSettings.on, backing: recordingSettings.backing, muteTab: recordingSettings.muteTab, volume: recordingSettings.volume }
        : null,
      hasBacking: recording.state.backing !== null,
    }),
    [state.tracks, state.activeTrack, state.metronome, recordingSettings, recording.state.backing],
  )
  const mixChoices = useMemo(() => [...builtInMixes(mixState), ...savedChoices(mixes)], [mixState, mixes])
  const recordingLocked = practiceBusy || editor.state.active
  const applyMix = (change: MixChange) => {
    const present = (list: number[]) => list.filter((index) => state.tracks.some((track) => track.index === index))
    // Solo first taken off, then put on, so that no moment has more tracks soloed than either mix.
    for (const track of state.tracks) {
      if (change.muted && track.muted !== change.muted.includes(track.index)) actions.setTrackMuted(track.index, !track.muted)
      if (change.solo && track.solo && !change.solo.includes(track.index)) actions.setTrackSolo(track.index, false)
      const volume = change.volumes && (change.volumes[track.index] ?? 1)
      if (volume !== undefined && Math.abs(volume - track.volume) > 0.001) actions.setTrackVolume(track.index, volume)
    }
    if (change.solo) for (const index of present(change.solo)) if (!state.tracks.find((track) => track.index === index)?.solo) actions.setTrackSolo(index, true)
    if (change.metronome !== undefined && change.metronome !== state.metronome) actions.setMetronome(change.metronome)
    const wanted = change.recording
    if (wanted && recordingSettings && !recordingLocked) {
      if (wanted.backing !== undefined && recording.state.backing && wanted.backing !== recordingSettings.backing) recording.actions.setBacking(wanted.backing)
      if (wanted.muteTab !== undefined && wanted.muteTab !== recordingSettings.muteTab) recording.actions.setMuteTab(wanted.muteTab)
      if (wanted.volume !== undefined && wanted.volume !== recordingSettings.volume) recording.actions.setVolume(wanted.volume)
      if (wanted.on !== undefined && wanted.on !== recordingSettings.on) recording.actions.setOn(wanted.on)
    }
  }

  useEffect(() => {
    if (!songId || !settingsJson) return
    if (pendingSave.current) window.clearTimeout(pendingSave.current.timer)
    pendingSave.current = {
      id: songId,
      json: settingsJson,
      timer: window.setTimeout(flushSave, 400),
    }
  }, [songId, settingsJson, flushSave])
  useEffect(() => {
    window.addEventListener('pagehide', flushSave)
    return () => window.removeEventListener('pagehide', flushSave)
  }, [flushSave])

  // A phone held sideways gives the tab the whole screen while the song
  // plays, or a practice take runs: the bars at the top and bottom and the
  // practice panel step aside until it is paused or the take ends.
  const immersive =
    ready &&
    sideways &&
    !editor.state.active &&
    !tuner.state.open &&
    !tracksOpen &&
    // Wait mode keeps its panel: it has Skip note, and says what was heard.
    ((state.isPlaying && !practice.state.open) || (practice.state.open && practising && practice.state.phase !== 'following'))

  // The editor, practice and the tuner each use the bottom of the screen, so one is open at a time.
  const togglePractice = () => {
    if (practice.state.open) {
      practice.actions.closePanel()
      return
    }
    if (tuner.state.open) tuner.actions.close()
    editor.actions.close()
    setTracksOpen(false)
    practice.actions.openPanel()
  }
  const toggleEditor = () => {
    if (editor.state.active) {
      editor.actions.close()
      return
    }
    if (setupOn) {
      const names = state.tracks.filter((track) => state.setups[track.index]).map((track) => track.label)
      setNotice(
        `The tab is shown for your capo and strings on ${names.join(', ')}. To edit it, show that track and set them back to as written under Sound and tuning, ${narrow ? 'in the panel opened at the top' : 'beside the tab'}.`,
      )
      return
    }
    if (practice.state.open) practice.actions.closePanel()
    if (tuner.state.open) tuner.actions.close()
    editor.actions.open()
  }
  const toggleTuner = () => {
    if (tuner.state.open) {
      tuner.actions.close()
      return
    }
    editor.actions.close()
    if (practice.state.open) practice.actions.closePanel()
    // The song would drown out the string being tuned.
    if (state.isPlaying) actions.playPause()
    tuner.actions.open()
  }
  const toggleFretboard = () => {
    setFretboardOpen((open) => {
      savePrefs({ showFretboard: !open })
      return !open
    })
  }
  const toggleChords = () => {
    setChordsOpen((open) => {
      savePrefs({ showChords: !open })
      return !open
    })
  }

  const sidebar = useRef<HTMLElement>(null)
  /** Scrolls the sidebar to the tracks, under their heading, which stays at the top. */
  const showTracks = () => {
    const list = sidebar.current
    const tracks = list?.querySelector('.tracks')
    const head = list?.querySelector('.sidebar-head')
    if (!list || !tracks || !head) return
    list.scrollTop += tracks.getBoundingClientRect().top - list.getBoundingClientRect().top - head.getBoundingClientRect().height
  }
  const tracksHidden = () => {
    const tracks = sidebar.current?.querySelector('.tracks')
    return !!tracks && tracks.getBoundingClientRect().top >= sidebar.current!.getBoundingClientRect().bottom - 20
  }
  const unfoldTracks = () => {
    setTrackListShown(true)
    savePrefs({ showTrackList: true })
    // Once they are in the page.
    requestAnimationFrame(showTracks)
  }
  const toggleVolumes = () => {
    if (!trackListShown) {
      unfoldTracks()
      setVolumesShown(true)
      savePrefs({ showVolumes: true })
      return
    }
    // Pressed under a long list of sections, the volumes are out of sight: they are gone to.
    const hidden = tracksHidden()
    if (!volumesShown || hidden) showTracks()
    if (volumesShown && hidden) return
    setVolumesShown(!volumesShown)
    savePrefs({ showVolumes: !volumesShown })
  }
  /** Whether the first track can be seen whole, clear of the heading that stays in sight. */
  const firstTrackInSight = () => {
    const list = sidebar.current
    const row = list?.querySelector('.track')
    const head = list?.querySelector('.sidebar-head')
    if (!list || !row || !head) return false
    const box = row.getBoundingClientRect()
    const area = list.getBoundingClientRect()
    const heading = head.getBoundingClientRect()
    const inside = box.top >= area.top - 1 && box.bottom <= area.bottom + 1
    // The heading can be stuck over the list, at its top or its bottom.
    return inside && (box.bottom <= heading.top + 1 || box.top >= heading.bottom - 1)
  }
  /** Folds the tracks away, or unfolds them; not in sight below the sections, they are gone to instead. */
  const toggleTrackList = () => {
    // Pressed with a pointer, as it was seen then: focusing the heading can scroll the list before the click.
    const inSight = trackSightAtPress.current ?? firstTrackInSight()
    trackSightAtPress.current = null
    if (!trackListShown) return unfoldTracks()
    if (!inSight) return showTracks()
    setTrackListShown(false)
    savePrefs({ showTrackList: false })
  }
  const toggleSections = () => {
    setSectionsShown(!sectionsShown)
    savePrefs({ showSections: !sectionsShown })
  }
  /** On a phone the panel slides over the tab; on a wide screen it is beside it, and can be put away. */
  const toggleSidebar = () => {
    if (narrow) return setTracksOpen((isOpen) => !isOpen)
    setSidebarShown(!sidebarShown)
    savePrefs({ showSidebar: !sidebarShown })
  }
  const sidebarOpen = narrow ? tracksOpen : sidebarShown
  const drawerOpen = narrow && tracksOpen
  const body = useRef<HTMLDivElement>(null)
  // Not while the tab has the whole screen: a brush of the hand would cover it.
  useSwipePanel(body, sidebar, tracksOpen, setTracksOpen, narrow && inPlayer && ready && !immersive)
  // Escape puts away what is on top: a dialog or a popup menu handles it
  // itself, then the slide-over panel, then the practice panel (which ends a
  // take in progress, as closing it with its button does). The keyboard goes
  // back to the button that opened what was closed.
  const escape = useRef<() => boolean>(() => false)
  useEffect(() => {
    escape.current = () => {
      const back = (area: Element | null, selector: string) => {
        if (area?.contains(document.activeElement)) document.querySelector<HTMLElement>(selector)?.focus()
      }
      if (drawerOpen) {
        setTracksOpen(false)
        back(sidebar.current, '.tracks-toggle')
        return true
      }
      if (practice.state.open) {
        const panel = document.querySelector('section.practice')
        practice.actions.closePanel()
        back(panel, '.transport button[title="Practice"]')
        return true
      }
      return false
    }
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return
      if (escape.current()) event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const currentSection = sectionAtBar(state.sections, state.currentBar)

  const toggleFingering = () => {
    setFingeringOn((on) => {
      savePrefs({ showFingering: !on })
      return !on
    })
  }

  const editing = editor.state.active
  // What Play does, for the button, Space and the foot pedal alike. With practice on it starts
  // and stops a take. A song already playing is paused, not restarted as a take, and without
  // a microphone there is no take, but the song still plays.
  const measuring = practiceBusy && !practising
  const { micReady, micOpening, way } = practice.state
  // Drums have no pitch to listen for.
  const playPractises = practice.state.open && (micReady || micOpening) && !activeTrack?.percussion
  const playButton: PlayButton = practiceBusy
    ? {
        icon: 'stop',
        label: measuring ? 'Stop measuring' : practice.state.trainer.running ? 'Stop trainer' : 'Stop practice',
        disabled: false,
        practice: false,
      }
    : state.isPlaying
      ? { icon: 'pause', label: 'Pause', disabled: !ready || !state.canPlay, practice: false }
      : {
          icon: 'play',
          label: playPractises ? PLAY_LABELS[way] : 'Play',
          disabled: !ready || !state.canPlay || (playPractises && micOpening),
          practice: playPractises,
        }
  const pressPlay = () => {
    if (practiceBusy) practice.actions.stop()
    else if (playButton.disabled) return
    else if (playPractises && !state.isPlaying) {
      actions.wake()
      practice.actions.start()
    } else actions.playPause()
  }

  // Space toggles playback from anywhere outside a text field. A button
  // reached with the keyboard keeps Space for itself, as usual; one that
  // only has focus because it was clicked does not, and there the key-up is
  // swallowed so the button is not "clicked" again by the same press. A
  // browser may call a clicked button :focus-visible once a key goes down,
  // so what was last pressed is remembered until Tab moves on.
  // It does what the Play button does.
  const spacePlays = useRef(pressPlay)
  useLayoutEffect(() => {
    spacePlays.current = pressPlay
  })
  const pressed = useRef<Element | null>(null)
  useEffect(() => {
    const onPress = (event: PointerEvent) => {
      pressed.current = event.target instanceof Element ? event.target.closest('button, a, summary') : null
    }
    const onTab = (event: KeyboardEvent) => {
      if (event.code === 'Tab') pressed.current = null
    }
    window.addEventListener('pointerdown', onPress, true)
    window.addEventListener('keydown', onTab, true)
    return () => {
      window.removeEventListener('pointerdown', onPress, true)
      window.removeEventListener('keydown', onTab, true)
    }
  }, [])
  useEffect(() => {
    if (!ready) return
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || isTextEntry(event.target)) return
      const target = event.target
      // In the editor a key is pressed all the time, which makes a clicked
      // button count as keyboard-focused; there Space always plays, and
      // buttons are pressed from the keyboard with Enter.
      if (
        !editing &&
        target instanceof HTMLElement &&
        target !== pressed.current &&
        target.matches('button:focus-visible, a:focus-visible, summary:focus-visible')
      ) {
        return
      }
      if (target instanceof HTMLElement && target.closest('dialog')) return
      event.preventDefault()
      if (event.type === 'keydown' && !event.repeat) spacePlays.current()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKey)
    }
  }, [editing, ready])

  // A foot pedal is a keyboard with a few keys. It works wherever the hands
  // would be busy, and stays out of the way of typing, sliders and dialogs.
  const pedal = useRef<(action: 'play' | 'restart' | 'next') => void>(() => {})
  useEffect(() => {
    pedal.current = (action) => {
      if (action === 'play') {
        if (practice.state.wait) practice.actions.skipWaitNote()
        else if (practice.state.phase !== 'starting') pressPlay()
        return
      }
      // A take or wait mode owns the position until it ends.
      if (practiceBusy) return
      if (action === 'restart') {
        actions.restart()
        return
      }
      // During a run-up the position is before the selection, which is what to move on from.
      const section = nextSection(state.sections, actions.selection()?.last ?? state.currentBar)
      if (!section) return
      if (state.hasLoopRange) actions.selectBars(section.startBar, section.endBar, false)
      else actions.jumpToBar(section.startBar)
    }
  })
  const pedalsOn = ready && !editing && !tuner.state.open
  useEffect(() => {
    if (!pedalsOn) return
    const onKey = (event: KeyboardEvent) => {
      const target = event.target
      if (isTyping(target) || document.querySelector('dialog[open]')) return
      // A focused slider or list keeps the keys it is used with, and only those:
      // Page Down would otherwise change the tempo as well as start the song.
      if (target instanceof HTMLElement && target.matches('input[type="range"], select') && isControlKey(event.code)) return
      const action = pedalKeyAction(event, pedalKeys)
      if (!action) return
      // Held, the key must not scroll the tab either.
      event.preventDefault()
      if (!event.repeat) pedal.current(action)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pedalKeys, pedalsOn])

  // Keys for the rest of the player; a pedal's keys and Space are handled above.
  const shortcut = useRef<(which: Shortcut) => void>(() => {})
  useEffect(() => {
    shortcut.current = (which) => {
      if (which === 'help') {
        setShortcutsOpen(true)
        return
      }
      // A take or wait mode owns the position and the tempo until it ends.
      if (practiceBusy && TAKE_OWNS.has(which)) return
      const selected = actions.selection()
      switch (which) {
        case 'restart':
          actions.restart()
          return
        case 'previousBar':
        case 'nextBar': {
          const bars = api?.score?.masterBars.length ?? 0
          const first = selected?.first ?? 0
          const last = selected?.last ?? bars - 1
          const bar = Math.min(last, Math.max(first, state.currentBar + (which === 'nextBar' ? 1 : -1)))
          if (bars > 0 && bar !== state.currentBar) actions.jumpToBar(bar)
          return
        }
        case 'previousSection':
        case 'nextSection': {
          const section =
            which === 'nextSection'
              ? nextSection(state.sections, selected?.last ?? state.currentBar)
              : previousSection(state.sections, selected?.first ?? state.currentBar)
          if (!section) return
          if (state.hasLoopRange) actions.selectBars(section.startBar, section.endBar, false)
          else actions.jumpToBar(section.startBar)
          return
        }
        // From the player's own values: a key held down comes faster than the page is drawn.
        case 'slower':
          actions.setSpeed((api?.playbackSpeed ?? state.speed) - SPEED_STEP)
          return
        case 'faster':
          actions.setSpeed((api?.playbackSpeed ?? state.speed) + SPEED_STEP)
          return
        case 'writtenTempo':
          actions.setSpeed(1)
          return
        case 'loop':
          actions.setLooping(!(api?.isLooping ?? state.isLooping))
          return
        case 'metronome':
          actions.setMetronome(api ? api.metronomeVolume === 0 : !state.metronome)
          return
        case 'countIn': {
          const order: CountIn[] = ['off', 'clicks', 'bar']
          actions.setCountIn(order[(order.indexOf(state.countIn) + 1) % order.length])
          return
        }
      }
    }
  })
  useEffect(() => {
    if (!pedalsOn) return
    const onKey = (event: KeyboardEvent) => {
      const target = event.target
      if (event.defaultPrevented || isTyping(target) || document.querySelector('dialog[open]')) return
      if (target instanceof HTMLSelectElement) return
      if (target instanceof HTMLElement && target.matches('input[type="range"]') && isControlKey(event.code)) return
      if (pedalKeyAction(event, pedalKeys)) return
      const which = shortcutFor(event)
      if (!which) return
      event.preventDefault()
      // Held, the arrows and the tempo keys go on; the switches do not flicker.
      if (event.repeat && !['previousBar', 'nextBar', 'slower', 'faster'].includes(which)) return
      shortcut.current(which)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pedalKeys, pedalsOn])

  // On an iPhone the song would follow the silent switch unless the page
  // asks to be treated as media playback, which needs a tap or key press.
  useEffect(() => {
    window.addEventListener('pointerdown', preferPlayback, true)
    window.addEventListener('keydown', preferPlayback, true)
    return () => {
      window.removeEventListener('pointerdown', preferPlayback, true)
      window.removeEventListener('keydown', preferPlayback, true)
    }
  }, [])

  // Dropping files anywhere on the window adds them.
  useEffect(() => {
    let depth = 0
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false
    const onEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return
      depth++
      setDragging(true)
    }
    const onLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragging(false)
    }
    const onOver = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault()
    }
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      depth = 0
      setDragging(false)
      void addFiles(Array.from(event.dataTransfer?.files ?? []))
    }
    window.addEventListener('dragenter', onEnter)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('dragover', onOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragenter', onEnter)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [addFiles])

  // Files opened with the installed app, or shared to it, are added as dropped ones are.
  const incoming = useRef(addFiles)
  useEffect(() => {
    incoming.current = addFiles
  })
  useEffect(() => {
    const add = (files: File[]) => {
      setFindOnlineOpen(false)
      return incoming.current(files)
    }
    onFilesOpened((files) => void add(files), () => setNotice('The file could not be opened.'))
    const failed = () => setNotice('The shared file could not be received. Add it with Add files instead.')
    const batch = takeSharedBatch()
    if (batch === 'failed') failed()
    receiveShared(
      batch,
      (names) => window.confirm(`Add ${names.join(', ')} to the library?`),
      async (files) => (await add(files))?.storageError === null,
    ).catch(failed)
  }, [])

  /** Opens a step of today's plan: its song, track, bars on a loop and tempo, with practice ready. */
  const runPlanStep = async (step: PlanStep) => {
    // A second press while the first is still adding the exercise would add it twice.
    if (startingStep.current) return
    startingStep.current = true
    try {
      let song = step.exercise
        ? library.songs?.find((item) => item.fileName === step.exercise?.fileName)
        : library.songs?.find((item) => item.id === step.songId)
      if (!song && step.exercise) {
        const exercise = EXERCISES.find((item) => item.id === step.exercise?.id)
        if (exercise) {
          const built = buildExercise(exercise, initialValues(exercise))
          const file = built.data.buffer.slice(
            built.data.byteOffset,
            built.data.byteOffset + built.data.byteLength,
          ) as ArrayBuffer
          song = await addSong({ title: built.title, artist: 'Exercise', fileName: built.fileName, data: file })
          await library.refresh()
        }
      }
      if (!song) {
        setNotice(`"${step.title}" is no longer in the library.`)
        return
      }
      if (tuner.state.open) tuner.actions.close()
      // Another track must be drawn before its bars can be selected, so it is opened afresh, as
      // is a first go at a song, whose first notes are only found on loading, and discarded edits.
      const inPlace =
        song.id === songIdRef.current &&
        step.kind !== 'new' &&
        !editorDirty &&
        (step.trackIndex === null || step.trackIndex === state.activeTrack)
      if (inPlace) {
        setPlanStepId(step.id)
        setPlanKeeps((kept) => ({
          speed: kept?.holdSpeed ? kept.speed : state.speed,
          stepSpeed: clampSpeed(step.speed ?? state.speed),
          holdSpeed: true,
          trackIndex: kept?.holdTrack ? kept.trackIndex : state.activeTrack,
          stepTrack: kept?.holdTrack ? kept.stepTrack : state.activeTrack,
          holdTrack: true,
        }))
        editor.actions.close()
        actions.stop()
        if (step.speed !== null) actions.setSpeed(step.speed)
        if (step.bars) {
          const count = api?.score?.masterBars.length ?? 0
          if (count > 0) {
            const first = Math.min(step.bars.first, count - 1)
            actions.selectBars(first, Math.min(Math.max(first, step.bars.last), count - 1), true)
          }
        } else {
          actions.clearLoopRange()
          actions.setLooping(false)
        }
        if (practice.state.phase === 'results' || practice.state.waitSummary) practice.actions.dismissResult()
      } else {
        // Results and the microphone belong to the song being left.
        if (practice.state.open) practice.actions.closePanel()
        if (!(await openNow(song, false, step))) return
      }
      // A step is ticked off by takes, which wait mode does not make.
      if (practice.state.way === 'wait') practice.actions.setWay('score', false)
      practice.actions.openPanel()
      // The panel takes height from the tab, which can push the bars out of view.
      if (inPlace) window.requestAnimationFrame(() => actions.revealPosition())
    } catch {
      setNotice('The exercise could not be saved in this browser.')
    } finally {
      startingStep.current = false
    }
  }
  const startPlanStep = (step: PlanStep) => {
    setPlaylist(null)
    guardEdits(() => void runPlanStep(step))
  }

  /**
   * Saves songs' lists and shows them. A message says when the browser could
   * not keep them; a dialog that asks for it gets the error to show itself.
   */
  const changeLists = async (changes: ListChanges, own = false) => {
    setListSaving(true)
    try {
      await saveSongLists(changes)
    } catch (error) {
      if (own) throw error
      setNotice('The lists could not be saved in this browser.')
    } finally {
      await library.refresh().catch(() => {})
      setListSaving(false)
    }
  }
  // The list being played through, without songs deleted since, and where the open song is in it.
  const playlistIds = playlist ? playlist.ids.filter((id) => library.songs?.some((song) => song.id === id && song.deletedAt === null)) : []
  const playlistAt = songId ? playlistIds.indexOf(songId) : -1
  const playlistSong = (step: number) => {
    const id = playlistIds[playlistAt + step]
    return id ? library.songs?.find((song) => song.id === id) : undefined
  }

  const planStepIndex = steps.findIndex((step) => step.id === planStepId)
  const planStep = planStepIndex >= 0 ? steps[planStepIndex] : null
  /** The next step still to do after the current one, going round to any left earlier in the plan. */
  const nextPlanStep = planStep
    ? [...steps.slice(planStepIndex + 1), ...steps.slice(0, planStepIndex)].find(
        (step) => !stepsDone.has(step.id) && !plan.skipped.has(step.id),
      )
    : undefined
  const movePlanOn = () => {
    if (!planStep) return
    // Asked first: choosing Cancel leaves the step as it was.
    guardEdits(() => {
      if (!stepsDone.has(planStep.id)) plan.skip(planStep.id)
      if (nextPlanStep) void runPlanStep(nextPlanStep)
      else leaveSong()
    })
  }

  /** Asks what to put in a drill of the selected bars, or of the current bar when none are selected. */
  const startDrill = () => {
    const score = api?.score
    if (!score) return
    const selected = actions.selection()
    const first = selected?.first ?? state.currentBar
    const last = selected?.last ?? state.currentBar
    // The bars on screen are only those of the saved song once the edits are saved or undone.
    const options: DrillOptions = editorDirty
      ? { problem: 'Save or undo your edits first, so the drill is made from the notes you keep.', rhythms: false, strings: false, leftOutPickup: false }
      : drillOptions(score, state.activeTrack, first, last)
    setDrillSource({ first, last, options })
  }
  const createDrill = async (choices: DrillChoices): Promise<string | void> => {
    const score = api?.score
    const id = songIdRef.current
    if (!score || !id || !drillSource) return 'The song is no longer open.'
    const { first, last } = drillSource
    const built = buildDrill(score, { songId: id, trackIndex: state.activeTrack, first, last }, choices)
    let song = library.songs?.find((item) => item.fileName === built.fileName)
    if (!song) {
      const data = built.data.buffer.slice(built.data.byteOffset, built.data.byteOffset + built.data.byteLength) as ArrayBuffer
      song = await addSong({ title: built.title, artist: 'Exercise', fileName: built.fileName, data })
    }
    // Drilled in the tuning the guitar is in now.
    await saveSongPitch(song.id, state.pitch)
    await library.refresh()
    if (practice.state.open) practice.actions.closePanel()
    await openNow(song)
  }

  const openPicker = () => fileInput.current?.click()
  const message = notice ?? (inPlayer ? state.error : null)

  return (
    <div
      className={['app', tracksOpen ? 'tracks-open' : '', !narrow && !sidebarShown ? 'sidebar-hidden' : '', immersive ? 'immersive' : '']
        .filter(Boolean)
        .join(' ')}
    >
      <header className="topbar">
        {inPlayer ? (
          <>
            {/* Named here too: on a narrow screen the word below is hidden. */}
            <button type="button" className="button" aria-label="Library" onClick={backToLibrary}>
              <Icon name="back" />
              <span className="button-label">Library</span>
            </button>
            {ready && (
              <button
                type="button"
                className="icon-button tracks-toggle"
                aria-label="Sections and tracks"
                title={sidebarOpen ? 'Hide the panel with the sound, sections and tracks' : 'Show the sound, sections and tracks'}
                aria-expanded={sidebarOpen}
                onClick={toggleSidebar}
              >
                <Icon name="tracks" />
              </button>
            )}
          </>
        ) : (
          <span className="brand">
            <img src="/favicon.svg" alt="" width={24} height={24} />
            RiffMaster
          </span>
        )}
        <div className="song">
          {ready && (
            <>
              <span className="song-title">{state.title}</span>
              {state.artist && <span className="song-artist">{state.artist}</span>}
            </>
          )}
        </div>
        {ready && seekAbove && <Seek state={state} actions={actions} practiceBusy={practiceBusy} />}
        {inPlayer && playlist && playlistAt >= 0 && (
          <nav className="playlist" aria-label={`Playing through ${playlist.name}`}>
            <button
              type="button"
              className="icon-button"
              aria-label="Previous song in the list"
              disabled={!playlistSong(-1)}
              onClick={() => {
                const song = playlistSong(-1)
                if (song) open(song)
              }}
            >
              <Icon name="back" />
            </button>
            <span className="playlist-place">
              <span className="playlist-name">{playlist.name}</span>
              <span className="playlist-long">
                {' '}
                {playlistAt + 1} of {playlistIds.length}
              </span>
              <span className="playlist-short" aria-hidden="true">
                {playlistAt + 1}/{playlistIds.length}
              </span>
            </span>
            <button
              type="button"
              className="icon-button"
              aria-label="Next song in the list"
              disabled={!playlistSong(1)}
              onClick={() => {
                const song = playlistSong(1)
                if (song) open(song)
              }}
            >
              <Icon name="next" />
            </button>
          </nav>
        )}
        <button
          type="button"
          className="icon-button shortcuts-button"
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
          aria-keyshortcuts="?"
          onClick={() => setShortcutsOpen(true)}
        >
          <Icon name="keyboard" />
        </button>
        <SyncButton />
        <ThemeToggle />
        <input
          ref={fileInput}
          type="file"
          accept={PICKER_ACCEPT}
          multiple
          hidden
          onChange={(event) => {
            void addFiles(Array.from(event.target.files ?? []))
            event.target.value = ''
          }}
        />
      </header>

      {message && (
        <div className="error" role="alert">
          <span>{message}</span>
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss"
            onClick={() => {
              setNotice(null)
              actions.dismissError()
            }}
          >
            <Icon name="close" />
          </button>
        </div>
      )}
      {!window.isSecureContext && !closed.has('insecure') && (
        <div className="error" role="status">
          <span>
            This page was opened without HTTPS, so the browser blocks the microphone: practice
            and the tuner will not work. On a phone, use the https:// address (see "On a phone" in the README).
          </span>
          {closeButton('insecure')}
        </div>
      )}
      {library.blocked && !closed.has('blocked') && (
        <div className="error" role="alert">
          <span>
            The app was updated, and another tab still has the old version open. Close the other
            tabs of this app and the library will appear.
          </span>
          {closeButton('blocked')}
        </div>
      )}
      {library.storageError && !closed.has('storage') && (
        <div className="error" role="alert">
          <span>
            This browser is not letting the app save songs, so the library is unavailable. Private
            browsing windows often block this.
          </span>
          {closeButton('storage')}
        </div>
      )}

      {/* The player stays mounted behind the library so its sounds stay loaded.
          It is hidden without collapsing, because the score cannot be laid
          out in an element that has no width. */}
      <div
        ref={body}
        className={['body', inPlayer ? '' : 'parked', practiceBusy ? 'locked' : '', editor.state.active ? 'editing' : '', state.isPlaying ? 'playing' : '']
          .filter(Boolean)
          .join(' ')}
        inert={!inPlayer}
      >
        {/* Slid out of view on a narrow screen, the list must not take keyboard focus either. */}
        {/* Over the tab beside the slide-over panel: a tap there only puts the panel away. */}
        {drawerOpen && <div className="sidebar-scrim" aria-hidden="true" onClick={() => setTracksOpen(false)} />}
        <aside ref={sidebar} className="sidebar" aria-label="Sections and tracks" inert={!sidebarOpen}>
          {ready && (
            <SoundSettings
              recording={recording.state.info && recording.state.settings?.on ? recording.part : null}
              masterVolume={state.masterVolume}
              pitch={state.pitch}
              track={activeTrack}
              setup={activeTrack && state.setups[activeTrack.index]}
            >
              <label className="master-volume">
                <span>Volume</span>
                <input
                  type="range"
                  min={0}
                  max={MAX_VOLUME}
                  step={0.05}
                  value={state.masterVolume}
                  aria-valuetext={`${Math.round(state.masterVolume * 100)}%`}
                  onChange={(event) => actions.setMasterVolume(Number(event.target.value))}
                />
                <span className="volume-value">{Math.round(state.masterVolume * 100)}%</span>
              </label>
              <TuningPicker
                tuning={activeTrack?.writtenTuning ?? []}
                pitch={state.pitch}
                onChange={actions.setPitch}
                disabled={practiceBusy}
              />
              {activeTrack && activeTrack.writtenTuning.length > 0 && (
                <GuitarSetupPicker
                  track={activeTrack}
                  pitch={state.pitch}
                  setup={state.setups[activeTrack.index]}
                  onChange={(setup) => actions.setGuitarSetup(activeTrack.index, setup)}
                  disabled={practiceBusy || editor.state.active}
                />
              )}
              <RecordingControls
                state={recording.state}
                pitch={state.pitch}
                disabled={practiceBusy || editor.state.active}
                practising={practice.state.open}
                onAdd={(file) => void recording.actions.add(file)}
                onOn={recording.actions.setOn}
                onVolume={recording.actions.setVolume}
                onMuteTab={recording.actions.setMuteTab}
                onAddBacking={(file) => void recording.actions.addBacking(file)}
                onBacking={recording.actions.setBacking}
                onOpenLineUp={() => setLineUpOpen(true)}
              />
            </SoundSettings>
          )}
          {ready && state.sections.length > 0 && (
            <>
              <h2>
                <button
                  type="button"
                  className="sidebar-fold"
                  aria-expanded={sectionsShown}
                  title={`${sectionsShown ? 'Fold the sections away' : 'Show the sections'}. Previous or next section: Shift ← or Shift →${pedalKeys.next ? `; the next also ${keyLabel(pedalKeys.next)}` : ''}`}
                  onClick={toggleSections}
                >
                  Sections <Icon name="down" size={12} />
                  {!sectionsShown && currentSection >= 0 && <span className="sidebar-now">{state.sections[currentSection].name}</span>}
                </button>
              </h2>
              {sectionsShown && (
                <SectionList
                  sections={state.sections}
                  currentBar={state.currentBar}
                  locked={practiceBusy}
                  onJump={(section) => {
                    actions.jumpToBar(section.startBar)
                    setTracksOpen(false)
                  }}
                  onLoop={(section) => {
                    actions.selectBars(section.startBar, section.endBar, true)
                    setTracksOpen(false)
                  }}
                />
              )}
            </>
          )}
          {ready && (
            <>
              {/* Stays in sight below a long list of sections. */}
              <div className="sidebar-head">
                <h2>
                  <button
                    type="button"
                    className="sidebar-jump"
                    aria-expanded={trackListShown}
                    title={`${trackListShown ? 'Fold the tracks away' : 'Show the tracks'}. Shown: ${activeTrack?.label ?? 'none'}`}
                    onPointerDown={() => {
                      trackSightAtPress.current = firstTrackInSight()
                    }}
                    onClick={toggleTrackList}
                  >
                    Tracks <Icon name="down" size={12} />
                    {activeTrack && <span className="sidebar-now">{activeTrack.label}</span>}
                  </button>
                </h2>
                <button type="button" className="toggle" aria-pressed={volumesShown} title="The volume and sound of each track" onClick={toggleVolumes}>
                  Volumes
                </button>
              </div>
              {trackListShown && (
                <MixPresets
                  choices={mixChoices}
                  state={mixState}
                  recordingLocked={recordingLocked}
                  onPick={(choice) => applyMix(choice.change)}
                  onSave={() => setSavingMix(true)}
                  onRemove={(name) => setMixes((saved) => saved.filter((mix) => mix.name !== name))}
                />
              )}
              {trackListShown && (
                <TrackList
                  tracks={state.tracks}
                  activeTrack={state.activeTrack}
                  actions={actions}
                  locked={practiceBusy}
                  volumes={volumesShown}
                  sounds={state.sounds}
                  onPick={() => setTracksOpen(false)}
                />
              )}
            </>
          )}
        </aside>
        <div className="tab-column">
          {ready && chordsOpen && (
            <ChordStrip
              api={api}
              trackIndex={activeTrack?.index}
              capo={activeTrack?.capo ?? 0}
              tick={state.currentTick}
              onJump={actions.jumpToBar}
              locked={practiceBusy}
            />
          )}
          <main className="viewport" ref={viewportRef}>
            {!ready && (
              <div className="empty">
                <p>Opening…</p>
              </div>
            )}
            <div className="score-wrap">
              <div className="score" ref={scoreRef} />
              <div className="fingers" ref={fingersRef} aria-hidden="true" />
              <div className="marks" ref={marksRef} aria-hidden="true" />
              <div className="edit-layer" ref={editLayerRef} aria-hidden="true" hidden />
            </div>
          </main>
        </div>
        {ready && <ZoomControl zoom={state.zoom} disabled={!ready} onZoom={(zoom) => actions.setZoom(zoom)} />}
      </div>

      {!inPlayer && (
        <LibraryView
          songs={library.songs}
          progress={libraryProgress}
          streak={practiceSummary.streak}
          weekMinutes={practiceSummary.minutes}
          busy={busy || listSaving}
          onOpen={(song) => {
            setPlaylist(null)
            open(song)
          }}
          list={libraryList}
          onShowList={setLibraryList}
          kind={libraryKind}
          onShowKind={setLibraryKind}
          onEditLists={(song) => setListsFor(song.id)}
          onMove={(list, song, step) => void changeLists(moveInList(library.songs ?? [], list, song.id, step))}
          onPlayList={(list) => {
            const order = songsInList(library.songs ?? [], list)
            if (order.length === 0) return
            setPlaylist({ name: list, ids: order.map((song) => song.id) })
            open(order[0])
          }}
          onRenameList={setRenaming}
          onDeleteList={(list) => {
            if (!window.confirm(`Delete the list "${list}"? Its songs stay in the library.`)) return
            void changeLists(deleteList(library.songs ?? [], list)).then(() => setLibraryList(null))
          }}
          onAdd={openPicker}
          onNew={() => setNewTabOpen(true)}
          onExercises={() => setExercisesOpen(true)}
          onFindNote={() => setFindNoteOpen(true)}
          onChordSwap={() => setChordSwapOpen(true)}
          onFindOnline={() => setFindOnlineOpen(true)}
          onBackup={() => setBackup({ file: null })}
          onDelete={(song) => {
            if (window.confirm(`Remove "${song.title}" from the library?`)) {
              void library.remove(song.id)
            }
          }}
          plan={
            <PlanCard
              steps={steps}
              done={stepsDone}
              skipped={plan.skipped}
              minutes={plan.minutes}
              disabled={busy}
              onMinutes={plan.setMinutes}
              onStart={startPlanStep}
              routines={library.routines}
              routine={routine}
              onPick={setRoutineId}
              onDeleteRoutine={(item) => {
                if (!window.confirm(`Delete the routine "${item.name}"? It goes from your other devices too.`)) return
                setRoutineId(null)
                void library.removeRoutine(item.id).catch(() => setNotice('The routine could not be deleted in this browser.'))
              }}
            />
          }
        />
      )}

      {ready && !state.canPlay && (
        <div className="sound-progress" role="status">
          Loading sounds… {Math.round(state.soundProgress * 100)}%
        </div>
      )}

      {ready && fretboardOpen && (
        <Fretboard
          api={api}
          track={activeTrack}
          isPlaying={state.isPlaying}
          tick={state.currentTick}
          fingerings={fingerings}
          pitch={state.pitch}
        />
      )}

      {ready && tuner.state.open && (
        <TunerPanel state={tuner.state} tuning={guitarTuning} onClose={(keyboard) => {
            tuner.actions.close()
            // To the button that opens it, or the menu that has it.
            if (keyboard) document.querySelector<HTMLElement>('.more > .toggle, .transport button[title="Tuner"]')?.focus()
          }} />
      )}

      {ready && planStep && (
        <PlanBar
          key={planStep.id}
          step={planStep}
          number={planStepIndex + 1}
          total={steps.length}
          done={stepsDone.has(planStep.id)}
          hasNext={nextPlanStep !== undefined}
          locked={practiceBusy}
          onNext={movePlanOn}
          onEnd={() => setPlanStepId(null)}
        />
      )}

      {ready && planStepId !== null && !planStep && (
        <div className="plan-bar" role="status">
          <span className="plan-bar-text">This step is no longer in the plan: the tab, the routine or the day changed.</span>
          <button type="button" className="icon-button" aria-label="Leave the plan" onClick={() => setPlanStepId(null)}>
            <Icon name="close" />
          </button>
        </div>
      )}

      {ready && picking && (
        <div className="picking-hint" role="status">
          {picking.first === null
            ? 'Tap the first bar to select.'
            : `Bar ${picking.first + 1}. Now tap the last bar, or the same one again for just this bar. Turn on Loop to repeat it.`}
        </div>
      )}

      {ready && editor.state.active && (
        <EditorPanel
          state={editor.state}
          actions={editor.actions}
          score={api?.score ?? null}
          hasOriginal={hasOriginalFile}
          onRestoreOriginal={() => void restoreOriginalFile()}
          onClose={editor.actions.close}
        />
      )}

      {ready && practice.state.open && (
        <PracticePanel
          state={practice.state}
          actions={practice.actions}
          speed={state.speed}
          drums={activeTrack?.percussion ?? false}
          takes={trackTakes}
          progress={trackProgress}
          recorded={recorded}
          listening={listen.state}
          onListen={listen.actions.listen}
          onStopListening={listen.actions.stop}
          onMix={listen.actions.setMix}
          onDrill={startDrill}
          onLoopBar={(bar) => actions.selectBars(bar, bar, true)}
          onPractiseMistakes={(passages) => {
            actions.wake()
            practice.actions.practiseMistakes(passages)
          }}
          onClearHistory={() => {
            const id = songId
            const trackIndex = state.activeTrack
            if (!id || !window.confirm('Clear the practice history of this track?')) return
            listen.actions.stop()
            void clearTakes(id, trackIndex).then(
              () => setTakes((list) => list.filter((take) => take.trackIndex !== trackIndex)),
              () => setNotice('The practice history could not be cleared.'),
            )
          }}
        />
      )}

      {inPlayer && (
        <Transport
          state={state}
          actions={actions}
          play={playButton}
          onPlay={pressPlay}
          pedalKeys={pedalKeys}
          practiceOpen={practice.state.open}
          practiceBusy={practiceBusy}
          onTogglePractice={togglePractice}
          fretboardOpen={fretboardOpen}
          onToggleFretboard={toggleFretboard}
          chordsOpen={chordsOpen}
          onToggleChords={toggleChords}
          fingeringOn={fingeringOn}
          onToggleFingering={toggleFingering}
          tunerOpen={tuner.state.open}
          onToggleTuner={toggleTuner}
          editorOpen={editor.state.active}
          onToggleEditor={toggleEditor}
          onPedal={() => setPedalOpen(true)}
          picking={picking}
          seekAbove={seekAbove}
          controls={roomForNames ? 'full' : roomForAll ? 'compact' : 'menu'}
        />
      )}

      {newTabOpen && (
        <NewTabDialog
          onClose={() => setNewTabOpen(false)}
          onCreate={async (data, title, artist) => {
            try {
              const song = await addSong({ title, artist, fileName: `${title}.gp`, data })
              await library.refresh()
              setNewTabOpen(false)
              open(song, true)
            } catch {
              return 'The tab could not be saved in this browser.'
            }
          }}
        />
      )}

      {exercisesOpen && (
        <ExerciseDialog
          onClose={() => setExercisesOpen(false)}
          onOpen={async ({ title, fileName, data }) => {
            // An exercise opened before is found again by its file name, so
            // its practice history and any edits made to it are kept.
            const known = library.songs?.find((song) => song.fileName === fileName)
            if (known) {
              open(known)
              return
            }
            try {
              const file = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
              const song = await addSong({ title, artist: 'Exercise', fileName, data: file })
              await library.refresh()
              open(song)
            } catch {
              return 'The exercise could not be saved in this browser.'
            }
          }}
        />
      )}

      {findOnlineOpen && <FindOnlineDialog onAdd={openPicker} onClose={() => setFindOnlineOpen(false)} />}

      {findNoteOpen && <FindNoteDialog onClose={() => setFindNoteOpen(false)} />}
      {chordSwapOpen && <ChordSwapDialog onClose={() => setChordSwapOpen(false)} />}

      {listsFor && library.songs?.some((song) => song.id === listsFor) && (
        <SongListsDialog
          song={library.songs.find((song) => song.id === listsFor)!}
          lists={allLists(library.songs).map((item) => item.name)}
          onChange={async (name, on) => {
            const songs = library.songs ?? []
            await changeLists(on ? addToList(songs, listsFor, name) : removeFromList(songs, listsFor, name), true)
          }}
          onClose={() => setListsFor(null)}
        />
      )}

      {renaming && (
        <FormDialog
          title="Rename list"
          submitLabel="Rename"
          fields={[{ name: 'name', label: 'Name', type: 'text', required: true }]}
          initial={{ name: renaming }}
          onSubmit={async (values) => {
            const name = cleanListName(values.name)
            if (!name) return 'Give the list a name.'
            await changeLists(renameList(library.songs ?? [], renaming, name))
            setLibraryList(name)
          }}
          onClose={() => setRenaming(null)}
        />
      )}

      {savingMix && ready && (
        <FormDialog
          title="Save mix"
          submitLabel="Save"
          intro="Keeps each track's mute, solo and volume, the click and the recording as they are now, with this song. A mix of the same name is replaced."
          fields={[{ name: 'name', label: 'Name', type: 'text', required: true }]}
          initial={{ name: `Mix ${mixes.length + 1}` }}
          onSubmit={(values) => {
            const name = values.name.trim().slice(0, MAX_MIX_NAME)
            if (!name) return 'Give the mix a name.'
            setMixes((saved) => keepMix(saved, captureMix(name, mixState)))
          }}
          onClose={() => setSavingMix(false)}
        />
      )}

      {lineUpOpen && ready && recording.state.info && (
        <RecordingDialog
          state={recording.state}
          fromTick={state.currentTick}
          fromBar={state.currentBar + 1}
          onLineUp={() => void recording.actions.lineUp()}
          onNudge={recording.actions.nudge}
          onStartTapping={recording.actions.startTapping}
          onTap={recording.actions.tap}
          onStopTapping={recording.actions.stopTapping}
          onReplace={(file) => void recording.actions.add(file)}
          onRemove={() => {
            setLineUpOpen(false)
            void recording.actions.remove()
          }}
          onAddBacking={(file) => void recording.actions.addBacking(file)}
          onRemoveBacking={() => void recording.actions.remove('backing')}
          onClose={() => setLineUpOpen(false)}
        />
      )}

      {backup && (
        <BackupDialog
          initialFile={backup.file}
          onRestored={library.refresh}
          onClose={() => setBackup(false)}
        />
      )}

      {shortcutsOpen && <ShortcutsDialog pedalKeys={pedalKeys} onClose={() => setShortcutsOpen(false)} />}

      {pedalOpen && (
        <PedalDialog
          keys={pedalKeys}
          onChange={(keys) => {
            setPedalKeys(keys)
            savePedalKeys(keys)
          }}
          onClose={() => setPedalOpen(false)}
        />
      )}

      {drillSource && (
        <DrillDialog
          label={
            drillSource.first === drillSource.last
              ? `Bar ${drillSource.first + 1}`
              : `Bars ${drillSource.first + 1}–${drillSource.last + 1}`
          }
          options={drillSource.options}
          onCreate={createDrill}
          onClose={() => setDrillSource(null)}
        />
      )}

      {leaving && (
        <ChoiceDialog
          title="Save your changes?"
          onClose={() => setLeaving(null)}
          choices={[
            { label: 'Cancel', onChoose: () => setLeaving(null) },
            {
              label: 'Discard',
              onChoose: () => {
                const { then } = leaving
                setLeaving(null)
                then()
              },
            },
            {
              label: 'Save',
              primary: true,
              onChoose: () => {
                const { then } = leaving
                setLeaving(null)
                void editor.actions.save().then((saved) => {
                  if (saved) then()
                })
              },
            },
          ]}
        >
          “{state.title}” has edits that are not saved yet.
        </ChoiceDialog>
      )}

      {immersive && !practice.state.open && (
        <button type="button" className="float-pause" aria-label="Pause" title="Pause and show the controls" onClick={actions.playPause}>
          <Icon name="pause" size={20} />
        </button>
      )}
      {immersive && practice.state.open && (
        <div className="float-practice">
          <button
            type="button"
            className="float-pause"
            aria-label={practice.state.trainer.running ? 'Stop trainer' : 'Stop practice'}
            title={practice.state.trainer.running ? 'Stop the trainer and show the controls' : 'Stop the take and show the controls'}
            onClick={practice.actions.stop}
          >
            <Icon name="stop" size={18} />
          </button>
          {practice.state.live && (
            <span className="float-live" role="status">
              {practice.state.live.hit} / {practice.state.live.total} notes
            </span>
          )}
        </div>
      )}

      {dragging && <div className="drop-overlay">Drop to add to your library</div>}
    </div>
  )
}
