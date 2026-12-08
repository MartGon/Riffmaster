import * as alphaTab from '@coderline/alphatab'
import { describe, expect, it } from 'vitest'
import { instrumentOf } from './instrument'

const fsModule = 'node:fs'
const { existsSync, readFileSync } = (await import(/* @vite-ignore */ fsModule)) as {
  existsSync(path: URL): boolean
  readFileSync(path: URL): Uint8Array
}

const GUITAR = [64, 59, 55, 50, 45, 40]
const BASS = [43, 38, 33, 28]
const of = (name: string, program = 0, tuning: number[] = [], percussion = false) => instrumentOf({ name, program, tuning, percussion })

describe('instrumentOf', () => {
  it('goes by the name first', () => {
    expect(of('Lead Vocals - Trumpet', 56)).toBe('voice')
    expect(of('Harmony Vocals - Synth Voice', 54)).toBe('voice')
    expect(of('Rhythm Guitar', 0, GUITAR)).toBe('guitar')
    expect(of('Synth Bass', 81)).toBe('bass')
    expect(of('Bass drum', 0, [], true)).toBe('drums')
    expect(of('Acoustic Grand Piano', 0)).toBe('keys')
    expect(of('Keyboards - Lead 3 (calliope)', 82)).toBe('keys')
    expect(of('Alto Sax', 65)).toBe('wind')
    expect(of('Bassoon', 70)).toBe('wind')
    expect(of('Contrabass', 43)).toBe('strings')
  })

  it('knows drums by their staff', () => {
    expect(of('Track 9', 0, [], true)).toBe('drums')
  })

  it('then by the sound played', () => {
    expect(of('Track 1', 29, GUITAR)).toBe('guitar')
    expect(of('Track 2', 33, BASS)).toBe('bass')
    expect(of('Track 3', 48)).toBe('strings')
    expect(of('Track 4', 52)).toBe('voice')
    expect(of('Track 5', 61)).toBe('brass')
    expect(of('Track 6', 73)).toBe('wind')
    expect(of('Track 7', 89)).toBe('synth')
    expect(of('Track 8', 105, GUITAR)).toBe('guitar')
    expect(of('Track 9', 118)).toBe('drums')
  })

  it('and for a fretted part without a sound of its own, by its strings', () => {
    expect(of('Track 1', 125, BASS)).toBe('bass')
    expect(of('Track 1', 125, GUITAR)).toBe('guitar')
    expect(of('Track 1', 125)).toBe('other')
  })

  const file = new URL('../../samples/californication.gp', import.meta.url)
  it.skipIf(!existsSync(file))('names the tracks of a song', () => {
    const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(readFileSync(file)))
    const found = score.tracks.map((track) =>
      instrumentOf({ name: track.name, percussion: track.staves[0].isPercussion, program: track.playbackInfo.program, tuning: track.staves[0].tuning }),
    )
    expect(found).toEqual(['voice', 'voice', 'voice', 'guitar', 'guitar', 'bass', 'keys', 'keys', 'drums'])
  })
})
