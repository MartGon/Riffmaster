import * as alphaTab from '@coderline/alphatab'
import { describe, expect, it } from 'vitest'
import { tracksByInterest } from './defaultTrack'

const NOTES = ':4 3.3 3.3 3.3 3.3'
const RESTS = ':4 r r r r'
/** A score of tracks, each a name, a General MIDI program (or drums) and bars. */
function order(...tracks: [name: string, program: number | 'drums', bars: string[]][]): string[] {
  const tex = tracks.map(([name, program, bars]) => {
    // Only guitars and basses have strings here; the rest are written as drum or piano notes.
    const note = program === 'drums' ? '36' : program < 24 || program > 39 ? 'C4' : '3.3'
    return `\\track "${name}" \\instrument ${program === 'drums' ? 'percussion' : program} ${bars.join(' | ').replaceAll('3.3', note)}`
  })
  const importer = new alphaTab.importer.AlphaTexImporter()
  importer.initFromString(tex.join('\n'), new alphaTab.Settings())
  const score = importer.readScore()
  expect(score.tracks.length).toBe(tracks.length)
  return tracksByInterest(score).map((track) => track.name)
}

describe('the track a song opens on', () => {
  it('is the guitar that plays the most, not the first one', () => {
    expect(order(['Voice', 52, [NOTES, NOTES, NOTES]], ['Solo', 26, [RESTS, NOTES]], ['Rhythm', 27, [NOTES, NOTES]])).toEqual(['Rhythm', 'Solo', 'Voice'])
  })
  it('is the first of guitars that play as much', () => {
    expect(order(['One', 30, [NOTES]], ['Two', 25, [NOTES]])).toEqual(['One', 'Two'])
  })
  it('does not count held notes', () => {
    expect(order(['Held', 27, [':4 3.3 -.3 -.3 -.3', ':4 -.3 -.3 -.3 -.3']], ['Struck', 27, [':4 3.3 3.3 r r', RESTS]])).toEqual(['Struck', 'Held'])
  })
  it('does not count a part written on two staves twice', () => {
    expect(order(['Twice', 27, [`${NOTES} \\staff ${NOTES}`]], ['Once', 27, [NOTES, ':4 3.3 r r r']])).toEqual(['Once', 'Twice'])
  })
  it('is a bass before a busier voice, and before a silent guitar', () => {
    expect(order(['Voice', 52, [NOTES, NOTES]], ['Guitar', 27, [RESTS, RESTS]], ['Bass', 33, [NOTES, RESTS]])).toEqual(['Bass', 'Voice', 'Guitar'])
  })
  it('is the first of other instruments, and drums only if there is nothing else', () => {
    expect(order(['Drums', 'drums', [NOTES]], ['Piano', 0, [NOTES, RESTS]], ['Strings', 48, [NOTES, NOTES]])).toEqual(['Piano', 'Strings', 'Drums'])
    expect(order(['Drums', 'drums', [NOTES]], ['Guitar', 27, [RESTS]])).toEqual(['Guitar', 'Drums'])
  })
})
