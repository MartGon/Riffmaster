import { type ListenFor, TIMING_LEEWAYS, type TimingLeeway } from './matching'
import { defaultTrainerSettings, TRAINER_STEPS, TRAINER_THRESHOLDS, type TrainerSettings } from './trainer'

/** How the delay between the tab and the microphone is worked out. */
export type CalibrationMode = 'auto' | 'measured'

/** What Play starts with practice on: a scored take, the speed trainer, or wait mode. */
export const PRACTICE_WAYS = ['score', 'trainer', 'wait'] as const
export type PracticeWay = (typeof PRACTICE_WAYS)[number]

/**
 * Practice settings for this device. They are never synced: every device
 * has its own inputs and its own delays.
 */
export interface PracticeSettings {
  inputId: string | null
  mode: CalibrationMode
  /** Delay in ms measured with the earbud test, per input device. */
  measured: Record<string, number>
  /** Delay in ms learned from the last take, per input device; a starting point for the next one. */
  learned: Record<string, number>
  way: PracticeWay
  trainer: TrainerSettings
  /** Whether results are marked on the notes while the song is still playing. */
  liveMarks: boolean
  /** How strictly timing is judged. */
  leeway: TimingLeeway
  /** Whether takes score the notes and their timing, or the timing alone. */
  listen: ListenFor
}

const KEY = 'riffmaster.practice'
const defaults: PracticeSettings = {
  inputId: null,
  mode: 'auto',
  measured: {},
  learned: {},
  way: 'score',
  trainer: { ...defaultTrainerSettings },
  liveMarks: true,
  leeway: 'normal',
  listen: 'notes',
}

/** Before there was a choice of three, the trainer was a setting of its own that was on or off. */
type StoredTrainer = Partial<TrainerSettings & { enabled: boolean }>

function readWay(stored: unknown, trainer: StoredTrainer | undefined): PracticeWay {
  return PRACTICE_WAYS.find((way) => way === stored) ?? (trainer?.enabled === true ? 'trainer' : 'score')
}

function readTrainer(stored: StoredTrainer | undefined): TrainerSettings {
  return {
    threshold: TRAINER_THRESHOLDS.includes(stored?.threshold ?? -1)
      ? stored!.threshold!
      : defaultTrainerSettings.threshold,
    step: TRAINER_STEPS.includes(stored?.step ?? -1) ? stored!.step! : defaultTrainerSettings.step,
  }
}

export function loadPracticeSettings(): PracticeSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PracticeSettings>
    return {
      inputId: typeof stored.inputId === 'string' ? stored.inputId : null,
      mode: stored.mode === 'measured' ? 'measured' : 'auto',
      measured: { ...stored.measured },
      learned: { ...stored.learned },
      way: readWay(stored.way, stored.trainer),
      trainer: readTrainer(stored.trainer),
      liveMarks: stored.liveMarks !== false,
      leeway: TIMING_LEEWAYS.some((item) => item.id === stored.leeway) ? stored.leeway! : 'normal',
      listen: stored.listen === 'rhythm' ? 'rhythm' : 'notes',
    }
  } catch {
    return { ...defaults, trainer: { ...defaultTrainerSettings } }
  }
}

export function savePracticeSettings(settings: PracticeSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    // Without storage the settings last for this visit only.
  }
}
