import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadPracticeSettings, savePracticeSettings } from './deviceSettings'

describe('practice settings', () => {
  let stored: string | null
  beforeEach(() => {
    stored = null
    vi.stubGlobal('localStorage', {
      getItem: () => stored,
      setItem: (_: string, value: string) => {
        stored = value
      },
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('starts with a plain scored take', () => {
    expect(loadPracticeSettings().way).toBe('score')
  })

  it('remembers what Play starts', () => {
    savePracticeSettings({ ...loadPracticeSettings(), way: 'wait' })
    expect(loadPracticeSettings().way).toBe('wait')
  })

  it('reads the on and off switch the trainer used to have', () => {
    stored = JSON.stringify({ trainer: { enabled: true, threshold: 0.8, step: 0.1 } })
    expect(loadPracticeSettings()).toMatchObject({ way: 'trainer', trainer: { threshold: 0.8, step: 0.1 } })
    stored = JSON.stringify({ trainer: { enabled: false, threshold: 0.8, step: 0.1 } })
    expect(loadPracticeSettings().way).toBe('score')
  })

  it('prefers the choice made since, and ignores one it does not know', () => {
    stored = JSON.stringify({ way: 'score', trainer: { enabled: true } })
    expect(loadPracticeSettings().way).toBe('score')
    stored = JSON.stringify({ way: 'juggle' })
    expect(loadPracticeSettings().way).toBe('score')
  })

  it('listens for the notes unless timing only was chosen', () => {
    expect(loadPracticeSettings().listen).toBe('notes')
    savePracticeSettings({ ...loadPracticeSettings(), listen: 'rhythm' })
    expect(loadPracticeSettings().listen).toBe('rhythm')
    stored = JSON.stringify({ listen: 'drums' })
    expect(loadPracticeSettings().listen).toBe('notes')
  })
})
