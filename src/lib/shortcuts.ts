/** What a key does in the player, besides Space and the foot pedal's keys. */
export type Shortcut =
  | 'restart'
  | 'previousBar'
  | 'nextBar'
  | 'previousSection'
  | 'nextSection'
  | 'slower'
  | 'faster'
  | 'writtenTempo'
  | 'loop'
  | 'metronome'
  | 'countIn'
  | 'help'

/** The keys, as the list of shortcuts shows them. */
export const SHORTCUTS: { keys: string[]; what: string }[] = [
  { keys: ['Space'], what: 'Play or stop (with Practice open, start or stop a take)' },
  { keys: ['Home', 'R'], what: 'Back to the start of the selected bars, or of the song' },
  { keys: ['←', '→'], what: 'Previous or next bar' },
  { keys: ['Shift ←', 'Shift →'], what: 'Start of this or the previous section, or the next one' },
  { keys: ['−', '+'], what: 'Slower or faster, by 5%' },
  { keys: ['0'], what: 'The written tempo' },
  { keys: ['L'], what: 'Loop on or off' },
  { keys: ['M'], what: 'Metronome on or off' },
  { keys: ['C'], what: 'Count-in: off, clicks, the bar before' },
  { keys: ['?'], what: 'This list' },
]

/** A tooltip naming the keys that do the same, such as "Back to the start (Home, R or Page Up)". Keys left null are left out. */
export function withKeys(label: string, keys: (string | null | undefined)[]): string {
  const named = keys.filter((key): key is string => !!key)
  if (named.length === 0) return label
  const last = named.pop()
  return `${label} (${named.length > 0 ? `${named.join(', ')} or ${last}` : last})`
}

/**
 * The shortcut a key press is, if any. Letters and signs go by the
 * character typed, so they are where the keyboard's layout puts them;
 * arrows and Home by the key. Ctrl, Alt and Cmd leave the key to the
 * browser; Shift only matters on the arrows.
 */
export function shortcutFor(event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): Shortcut | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null
  if (event.code === 'ArrowLeft') return event.shiftKey ? 'previousSection' : 'previousBar'
  if (event.code === 'ArrowRight') return event.shiftKey ? 'nextSection' : 'nextBar'
  if (event.code === 'Home') return 'restart'
  switch (event.key) {
    case 'r':
    case 'R':
      return 'restart'
    case '-':
    case '_':
      return 'slower'
    case '+':
    case '=':
      return 'faster'
    case '0':
      return 'writtenTempo'
    case 'l':
    case 'L':
      return 'loop'
    case 'm':
    case 'M':
      return 'metronome'
    case 'c':
    case 'C':
      return 'countIn'
    case '?':
      return 'help'
    default:
      return null
  }
}

/** Shortcuts that move the position or change how the song is played, which a take keeps for itself. */
export const TAKE_OWNS: ReadonlySet<Shortcut> = new Set([
  'restart',
  'previousBar',
  'nextBar',
  'previousSection',
  'nextSection',
  'slower',
  'faster',
  'writtenTempo',
  'loop',
  'countIn',
])
