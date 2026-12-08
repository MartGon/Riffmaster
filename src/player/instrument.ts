/** The kind of instrument a track is, for the icon beside its name. */
export type Instrument = 'guitar' | 'bass' | 'drums' | 'keys' | 'voice' | 'synth' | 'strings' | 'brass' | 'wind' | 'other'

/** Words in a track's name, tried in order: a "bass drum" is drums, a "synth bass" a bass. */
const BY_NAME: [Instrument, RegExp][] = [
  ['drums', /\b(drums?|drum ?kit|percussion|perc|cymbals?|snare|hi-?hat|cajon|congas?|bongos?)\b/i],
  ['voice', /\b(vocals?|voices?|vox|vocal|choir|singer|sings?|backing vocals?|harmony vocals?|lyrics?)\b/i],
  ['bass', /\bbass\b/i],
  ['keys', /\b(piano|keys|keyboards?|organ|rhodes|wurlitzer|clavinet|clav|harpsichord|vibraphone|marimba|xylophone|celesta)\b/i],
  ['guitar', /\b(guitars?|gtr|banjo|mandolin|ukulele|uke|sitar|dobro)\b/i],
  ['synth', /\b(synth|synths|synthesi[sz]er|pad|lead synth|arp)\b/i],
  ['brass', /\b(trumpets?|trombones?|horns?|tuba|brass|cornet|flugelhorn)\b/i],
  ['wind', /\b(sax|saxophone|flute|clarinet|oboe|bassoon|piccolo|recorder|harmonica|whistle|bagpipes?)\b/i],
  ['strings', /\b(violins?|violas?|cellos?|strings|fiddle|harp|contrabass|orchestra)\b/i],
]

/** The General MIDI program's family (0–127), as an instrument. */
function byProgram(program: number): Instrument | null {
  if (program < 0 || program > 127) return null
  if (program <= 23) return 'keys' // pianos, tuned percussion, organs
  if (program <= 31) return 'guitar'
  if (program <= 39) return 'bass'
  if (program <= 51) return program === 47 ? 'drums' : 'strings' // timpani among the strings
  if (program <= 54) return 'voice' // choir aahs, voice oohs, synth voice
  if (program === 55) return 'strings' // orchestra hit
  if (program <= 63) return 'brass'
  if (program <= 79) return 'wind' // reeds and pipes
  if (program <= 103) return 'synth'
  if (program <= 107) return 'guitar' // sitar, banjo, shamisen, koto
  if (program === 109 || program === 111) return 'wind' // bagpipe, shanai
  if (program === 110) return 'strings' // fiddle
  if (program === 108) return 'keys' // kalimba
  if (program <= 119) return 'drums'
  return 'other'
}

/**
 * The instrument a track is: from its name first, as files often give a
 * voice part a trumpet or a synth to sound with; then drums from the
 * staff; then the sound it plays (its General MIDI program); then, for a
 * fretted part, its strings.
 */
export function instrumentOf(track: { name: string; percussion: boolean; program: number; tuning: number[] }): Instrument {
  for (const [instrument, words] of BY_NAME) {
    // A "bass drum" is part of the kit, not a bass.
    if (instrument === 'bass' && /\bbass ?drum\b/i.test(track.name)) continue
    if (words.test(track.name)) return instrument
  }
  if (track.percussion) return 'drums'
  const sound = byProgram(track.program)
  if (sound && sound !== 'other') return sound
  if (track.tuning.length > 0) return Math.max(...track.tuning) < 52 ? 'bass' : 'guitar'
  return sound ?? 'other'
}

/** The instrument's name, said with the icon. */
export const INSTRUMENT_NAMES: Record<Instrument, string> = {
  guitar: 'Guitar',
  bass: 'Bass',
  drums: 'Drums',
  keys: 'Keys',
  voice: 'Voice',
  synth: 'Synth',
  strings: 'Strings',
  brass: 'Brass',
  wind: 'Wind',
  other: 'Other instrument',
}
