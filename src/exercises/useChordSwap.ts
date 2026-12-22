import { useCallback, useEffect, useRef, useState } from 'react'
import { NoteDetector } from '../practice/detector'
import type { MicInput } from '../practice/micInput'
import { ChordSwapGame, type ChordSwapSettings, type ChordSwapStore, loadChordSwap, mergeResults, perMinute, resultsFor, saveChordSwap, type Strum, type SwapResult } from './chordSwap'
import { FIRST_AUDIO_MS, micProblem, openInput, STALLED_MS } from './gameInput'

export type SwapPhase = 'setup' | 'opening' | 'count' | 'playing' | 'done'

export interface SwapView {
  phase: SwapPhase
  error: string | null
  count: number
  /** Seconds left, in whole seconds as shown. */
  left: number
  /** Share of the time left, from 1 to 0. */
  share: number
  swaps: number
  wanted: 0 | 1
  /** The last strum, for as long as it says something about the chord waited for. */
  strum: Strum | null
  result: SwapResult | null
  /** The best and the last swaps per minute of the pair before this run. */
  before: { best: number; last: number } | null
}

const IDLE: SwapView = { phase: 'setup', error: null, count: 0, left: 0, share: 1, swaps: 0, wanted: 0, strum: null, result: null, before: null }

const COUNT_FROM = 3
const TICK_MS = 50

/** Runs Chord swap against the chosen audio input. */
export function useChordSwap() {
  const [view, setView] = useState<SwapView>(IDLE)
  const [store, setStore] = useState(loadChordSwap)
  const storeRef = useRef(store)
  /** Each start or stop gets a number, so what was on its way for an older one is dropped. */
  const run = useRef(0)
  const micRef = useRef<MicInput | null>(null)
  const timerRef = useRef<number | null>(null)
  const active = useRef(false)

  const release = useCallback(() => {
    run.current++
    active.current = false
    if (timerRef.current !== null) window.clearInterval(timerRef.current)
    timerRef.current = null
    micRef.current?.close()
    micRef.current = null
  }, [])

  const stop = useCallback(
    (error: string | null = null) => {
      release()
      setView({ ...IDLE, error })
    },
    [release],
  )

  /** Saves a change along with the results another tab may have added meanwhile. */
  const keep = useCallback((change: { settings?: Partial<ChordSwapSettings>; result?: SwapResult }) => {
    const { settings, results } = storeRef.current
    const next: ChordSwapStore = {
      settings: { ...settings, ...change.settings },
      results: mergeResults(mergeResults(results, loadChordSwap().results), change.result ? [change.result] : []),
    }
    storeRef.current = next
    setStore(next)
    saveChordSwap(next)
  }, [])

  const changeSettings = useCallback((settings: Partial<ChordSwapSettings>) => keep({ settings }), [keep])

  const start = useCallback(async () => {
    release()
    active.current = true
    const mine = run.current
    const { settings } = storeRef.current
    setView({ ...IDLE, phase: 'opening', left: settings.seconds })

    let mic: MicInput
    try {
      mic = await openInput()
    } catch (error) {
      if (mine !== run.current) return
      active.current = false
      setView({ ...IDLE, error: micProblem(error) })
      return
    }
    if (mine !== run.current) {
      mic.close()
      return
    }
    micRef.current = mic

    // Timed in the samples the detector has had, so strums and the timer share one clock.
    let fed = 0
    let lastBlockAt = performance.now()
    const audioNow = () => fed / mic.sampleRate
    let game: ChordSwapGame | null = null
    let nextAt = Number.POSITIVE_INFINITY
    let count = COUNT_FROM

    const detector = new NoteDetector(mic.sampleRate, (note) => {
      if (mine === run.current) game?.hear(note)
    })
    mic.onBlock = ({ samples }) => {
      lastBlockAt = performance.now()
      // The count starts with the first audio.
      if (fed === 0) nextAt = lastBlockAt + 1000
      fed += samples.length
      detector.feed(samples)
    }
    mic.onLost = () => {
      if (mine === run.current) stop('The audio input went away. Plug it back in and start again.')
    }

    const finish = (finished: ChordSwapGame) => {
      const result = finished.result(settings, Date.now())
      const earlier = resultsFor(mergeResults(storeRef.current.results, loadChordSwap().results), settings.chords).map(perMinute)
      // A run in which no change was heard says nothing about the player.
      if (result.swaps > 0) keep({ result })
      release()
      setView({
        ...IDLE,
        phase: 'done',
        swaps: result.swaps,
        result,
        before: earlier.length > 0 ? { best: Math.max(...earlier), last: earlier[earlier.length - 1] } : null,
      })
    }

    setView((current) => ({ ...current, phase: 'count', count }))
    timerRef.current = window.setInterval(() => {
      if (mine !== run.current) return
      const now = performance.now()
      if (now - lastBlockAt > (fed === 0 ? FIRST_AUDIO_MS : STALLED_MS)) {
        stop('The audio input stopped sending sound. Start again.')
        return
      }
      if (!game) {
        if (now < nextAt) return
        count--
        nextAt += 1000
        if (count > 0) {
          setView((current) => ({ ...current, count }))
          return
        }
        game = new ChordSwapGame(settings, audioNow())
      }
      const current = game
      const at = audioNow()
      const strum = current.settle(at).at(-1)
      if (current.finished(at)) {
        finish(current)
        return
      }
      const left = current.secondsLeft(at)
      setView((shown) => ({
        ...shown,
        phase: 'playing',
        left: Math.ceil(left),
        share: left / settings.seconds,
        swaps: current.swaps,
        wanted: current.wanted,
        strum: strum ?? shown.strum,
      }))
    }, TICK_MS)
  }, [keep, release, stop])

  // Timers and audio stop in a hidden page, so a run cannot go on fairly.
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === 'hidden' && active.current) stop('The run stopped because the app went to the background.')
    }
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [stop])

  useEffect(() => release, [release])

  return { view, settings: store.settings, results: store.results, changeSettings, start, stop }
}
