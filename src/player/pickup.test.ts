import * as alphaTab from '@coderline/alphatab'
import { describe, expect, it } from 'vitest'
import { rebuild, serialize } from '../editor/tree'
import { hasUnmarkedPickup, loadScore, numberBarsInOrder } from './pickup'

const settings = new alphaTab.Settings()

/** A Guitar Pro file of the alphaTex song, with its first bar marked as a pick-up or not. */
function file(tex: string, marked: boolean): Uint8Array {
  const importer = new alphaTab.importer.AlphaTexImporter()
  importer.initFromString(tex, settings)
  const score = importer.readScore()
  score.masterBars[0].isAnacrusis = marked
  return new alphaTab.exporter.Gp7Exporter().export(score, settings)
}

const read = (data: Uint8Array) => alphaTab.importer.ScoreLoader.loadScoreFromBytes(data, settings)

// Two eighths before a 3/4 bar, as "Happy Birthday" starts.
const pickup = '\\ts 3 4 :8 9.3 9.3 | :4 11.3 9.3 10.2 | :2 9.2 :4 r'

describe('pick-up bars', () => {
  it('marks a short first bar the file leaves unmarked, so it plays short', () => {
    const data = file(pickup, false)
    expect(read(data).masterBars[0].isAnacrusis).toBe(false)
    expect(hasUnmarkedPickup(read(data))).toBe(true)
    const score = loadScore(data, settings)
    expect(score.masterBars[0].isAnacrusis).toBe(true)
    expect(score.masterBars[1].start).toBe(960)
    expect(score.masterBars).toHaveLength(3)
  })

  it('plays the same as a file that marks it', () => {
    const ours = loadScore(file(pickup, false), settings)
    const theirs = read(file(pickup, true))
    expect(ours.masterBars.map((bar) => bar.start)).toEqual(theirs.masterBars.map((bar) => bar.start))
  })

  it('leaves a full first bar and a marked pick-up alone', () => {
    const full = read(file('\\ts 3 4 :4 9.3 9.3 9.3 | :4 11.3 9.3 10.2', false))
    expect(hasUnmarkedPickup(full)).toBe(false)
    expect(loadScore(file('\\ts 3 4 :4 9.3 9.3 9.3 | :4 11.3 9.3 10.2', false), settings).masterBars[1].start).toBe(2880)
    expect(hasUnmarkedPickup(read(file(pickup, true)))).toBe(false)
  })

  it('leaves a song of one short bar alone', () => {
    expect(hasUnmarkedPickup(read(file('\\ts 3 4 :8 9.3 9.3', false)))).toBe(false)
  })

  it('numbers the pick-up as bar 1, and an edited copy goes without the numbers', () => {
    const score = loadScore(file(pickup, false), settings)
    expect(score.masterBars.map((bar) => bar.barNumberText)).toEqual(['', '1', '2'])
    numberBarsInOrder(score)
    expect(score.masterBars.map((bar) => bar.barNumberText)).toEqual(['1', '2', '3'])
    const copy = rebuild(serialize(score), settings)
    expect(copy.masterBars.map((bar) => bar.barNumberText)).toEqual(['', '1', '2'])
  })

  it('leaves the numbers of a song without a pick-up alone', () => {
    const score = loadScore(file('\\ts 3 4 :4 9.3 9.3 9.3 | :4 11.3 9.3 10.2', false), settings)
    numberBarsInOrder(score)
    expect(score.masterBars.map((bar) => bar.barNumberText)).toEqual(['1', '2'])
  })
})
