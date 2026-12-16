import type * as alphaTab from '@coderline/alphatab'

/** The 128 General MIDI sounds, by program number. */
export const GM_SOUNDS: readonly string[] = [
  'Acoustic Grand Piano', 'Bright Acoustic Piano', 'Electric Grand Piano', 'Honky-tonk Piano', 'Electric Piano 1', 'Electric Piano 2', 'Harpsichord', 'Clavinet',
  'Celesta', 'Glockenspiel', 'Music Box', 'Vibraphone', 'Marimba', 'Xylophone', 'Tubular Bells', 'Dulcimer',
  'Drawbar Organ', 'Percussive Organ', 'Rock Organ', 'Church Organ', 'Reed Organ', 'Accordion', 'Harmonica', 'Tango Accordion',
  'Nylon Guitar', 'Steel Guitar', 'Jazz Guitar', 'Clean Electric Guitar', 'Muted Electric Guitar', 'Overdrive Guitar', 'Distortion Guitar', 'Guitar Harmonics',
  'Acoustic Bass', 'Finger Bass', 'Pick Bass', 'Fretless Bass', 'Slap Bass 1', 'Slap Bass 2', 'Synth Bass 1', 'Synth Bass 2',
  'Violin', 'Viola', 'Cello', 'Contrabass', 'Tremolo Strings', 'Pizzicato Strings', 'Orchestral Harp', 'Timpani',
  'String Ensemble 1', 'String Ensemble 2', 'Synth Strings 1', 'Synth Strings 2', 'Choir Aahs', 'Voice Oohs', 'Synth Voice', 'Orchestra Hit',
  'Trumpet', 'Trombone', 'Tuba', 'Muted Trumpet', 'French Horn', 'Brass Section', 'Synth Brass 1', 'Synth Brass 2',
  'Soprano Sax', 'Alto Sax', 'Tenor Sax', 'Baritone Sax', 'Oboe', 'English Horn', 'Bassoon', 'Clarinet',
  'Piccolo', 'Flute', 'Recorder', 'Pan Flute', 'Blown Bottle', 'Shakuhachi', 'Whistle', 'Ocarina',
  'Square Lead', 'Sawtooth Lead', 'Calliope Lead', 'Chiff Lead', 'Charang Lead', 'Voice Lead', 'Fifths Lead', 'Bass + Lead',
  'New Age Pad', 'Warm Pad', 'Polysynth Pad', 'Choir Pad', 'Bowed Pad', 'Metallic Pad', 'Halo Pad', 'Sweep Pad',
  'Rain', 'Soundtrack', 'Crystal', 'Atmosphere', 'Brightness', 'Goblins', 'Echoes', 'Sci-fi',
  'Sitar', 'Banjo', 'Shamisen', 'Koto', 'Kalimba', 'Bagpipe', 'Fiddle', 'Shanai',
  'Tinkle Bell', 'Agogo', 'Steel Drums', 'Woodblock', 'Taiko Drum', 'Melodic Tom', 'Synth Drum', 'Reverse Cymbal',
  'Guitar Fret Noise', 'Breath Noise', 'Seashore', 'Bird Tweet', 'Telephone Ring', 'Helicopter', 'Applause', 'Gunshot',
]

/** The sounds in groups of eight, as General MIDI orders them, guitars first. */
export const SOUND_GROUPS: readonly { name: string; first: number }[] = [
  { name: 'Guitars', first: 24 },
  { name: 'Basses', first: 32 },
  { name: 'Pianos', first: 0 },
  { name: 'Tuned percussion', first: 8 },
  { name: 'Organs', first: 16 },
  { name: 'Strings', first: 40 },
  { name: 'Ensembles', first: 48 },
  { name: 'Brass', first: 56 },
  { name: 'Reeds', first: 64 },
  { name: 'Pipes', first: 72 },
  { name: 'Synth leads', first: 80 },
  { name: 'Synth pads', first: 88 },
  { name: 'Synth effects', first: 96 },
  { name: 'Ethnic', first: 104 },
  { name: 'Percussive', first: 112 },
  { name: 'Sound effects', first: 120 },
]

/** Sounds chosen in place of the file's, by track index: General MIDI programs. */
export type TrackSounds = Record<number, number>

const isProgram = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 127

/** Sounds as stored, keeping only valid ones; null when none are left. */
export function cleanSounds(value: unknown): TrackSounds | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const out: TrackSounds = {}
  for (const [track, program] of Object.entries(value)) {
    if (/^\d+$/.test(track) && isProgram(program)) out[Number(track)] = program
  }
  return Object.keys(out).length > 0 ? out : null
}

const PROGRAM_CHANGE = 0xc0
const CONTROL_CHANGE = 0xb0
const BANK_SELECT = 0
const BANK_SELECT_LSB = 32
const PERCUSSION_CHANNEL = 9

/**
 * Makes the chosen tracks play their chosen sound: every program change on
 * their channels, the first one and those the file makes later, is set to
 * it, and every bank select to the first bank, where the General MIDI
 * sounds are. The song itself is left as written, so the editor saves the
 * file's own sounds. Returns how many events were changed.
 */
export function applySounds(midi: alphaTab.midi.MidiFile, score: alphaTab.model.Score, sounds: TrackSounds): number {
  const byChannel = new Map<number, number>()
  for (const track of score.tracks) {
    const program = sounds[track.index]
    if (program === undefined || !isProgram(program) || track.staves.some((staff) => staff.isPercussion)) continue
    for (const channel of [track.playbackInfo.primaryChannel, track.playbackInfo.secondaryChannel]) {
      if (channel !== PERCUSSION_CHANNEL) byChannel.set(channel, program)
    }
  }
  if (byChannel.size === 0) return 0
  let changed = 0
  for (const midiTrack of midi.tracks) {
    for (const event of midiTrack.events) {
      if (event.type === PROGRAM_CHANGE) {
        const change = event as alphaTab.midi.ProgramChangeEvent
        const program = byChannel.get(change.channel)
        if (program !== undefined && change.program !== program) {
          change.program = program
          changed++
        }
      } else if (event.type === CONTROL_CHANGE) {
        const control = event as alphaTab.midi.ControlChangeEvent
        if (!byChannel.has(control.channel)) continue
        if ((control.controller === BANK_SELECT || control.controller === BANK_SELECT_LSB) && control.value !== 0) {
          control.value = 0
          changed++
        }
      }
    }
  }
  return changed
}
