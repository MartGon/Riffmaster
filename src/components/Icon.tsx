const paths = {
  play: <path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none" />,
  pause: (
    <>
      <rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none" />
      <rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none" />
    </>
  ),
  stop: <rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" stroke="none" />,
  toStart: (
    <>
      <path d="M6 5.5v13" />
      <path d="M19 5v14L8.5 12z" fill="currentColor" stroke="none" />
    </>
  ),
  loop: (
    <>
      <path d="M17 2.5l3.5 3.5L17 9.5" />
      <path d="M3.5 11V9a3 3 0 0 1 3-3h14" />
      <path d="M7 21.5L3.5 18 7 14.5" />
      <path d="M20.5 13v2a3 3 0 0 1-3 3h-14" />
    </>
  ),
  leadIn: (
    <>
      <path d="M3 12h11" />
      <path d="M10.5 8l4 4-4 4" />
      <path d="M19 5v14" />
    </>
  ),
  wait: (
    <>
      <rect x="7" y="5" width="3.5" height="14" rx="1" />
      <rect x="13.5" y="5" width="3.5" height="14" rx="1" />
    </>
  ),
  pedal: (
    <>
      <path d="M4 19h16" />
      <path d="M6 19l11-9 2 2.5-7 6.5" />
      <circle cx="17.5" cy="7" r="1.5" />
    </>
  ),
  metronome: (
    <>
      <path d="M8.5 3h7l4 18h-15z" />
      <path d="M12 16l6-10" />
      <path d="M6.5 15h11" />
    </>
  ),
  countIn: (
    <>
      <circle cx="12" cy="13" r="8" />
      <path d="M12 9v4l2.5 2.5" />
      <path d="M9.5 2.5h5" />
    </>
  ),
  notation: (
    <>
      <path d="M9 18V5l11-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="17" cy="16" r="3" />
    </>
  ),
  tracks: (
    <>
      <path d="M4 6h16M4 12h16M4 18h16" />
    </>
  ),
  open: (
    <>
      <path d="M3.5 19V6a1.5 1.5 0 0 1 1.5-1.5h4.5l2 2.5H19A1.5 1.5 0 0 1 20.5 8.5V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19z" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16" />
      <path d="M9.5 7V4.5h5V7" />
      <path d="M6.5 7l1 13h9l1-13" />
    </>
  ),
  back: <path d="M14.5 5.5L8 12l6.5 6.5" />,
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
      <path d="M12 18v3" />
    </>
  ),
  fretboard: (
    <>
      <rect x="2.5" y="6" width="19" height="12" rx="1.5" />
      <path d="M8 6v12M13.5 6v12M2.5 10h19M2.5 14h19" />
    </>
  ),
  chords: (
    <>
      <rect x="6" y="3" width="12" height="18" rx="1" />
      <path d="M9 3v18M12 3v18M15 3v18M6 8h12M6 13h12" />
      <circle cx="10.5" cy="10.5" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="13.5" cy="15.5" r="1.5" fill="currentColor" stroke="none" />
    </>
  ),
  fingering: (
    <>
      <path d="M7.5 12V7M11 11V4M14.5 11V5M18 12V8" />
      <path d="M7.5 12v2.5a5.25 5.25 0 0 0 10.5 0V12" />
    </>
  ),
  tuner: (
    <>
      <path d="M4 16a8 8 0 0 1 16 0" />
      <path d="M12 16l3.5-6" />
      <path d="M12 4.5v2M5.5 9l1.4 1.2M18.5 9l-1.4 1.2" />
    </>
  ),
  history: (
    <>
      <path d="M4 19.5h16" />
      <path d="M5 15l4.5-5 4 3L19 6" />
    </>
  ),
  exercise: <path d="M7 7.5v9M17 7.5v9M3.5 10v4M20.5 10v4M7 12h10" />,
  /** Find the note: aim for one note, against the clock. */
  target: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
    </>
  ),
  /** Chord swap: from one to the other and back. */
  swap: (
    <>
      <path d="M4 8.5h15M15 4.5l4 4-4 4" />
      <path d="M20 15.5H5M9 11.5l-4 4 4 4" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20h4L19 9l-4-4L4 16z" />
      <path d="M13.5 6.5l4 4" />
    </>
  ),
  undo: (
    <>
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </>
  ),
  redo: (
    <>
      <path d="M15 14l5-5-5-5" />
      <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
    </>
  ),
  select: (
    <>
      <path d="M8 4H5v16h3" />
      <path d="M16 4h3v16h-3" />
      <path d="M10 12h4" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </>
  ),
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  /** Half light, half dark: the theme follows the system. */
  contrast: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" />
    </>
  ),
  cloud: <path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9.5z" />,
  /** Synced: a cloud with a tick. */
  cloudDone: (
    <>
      <path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9.5z" />
      <path d="M9.5 13.5l2 2 3.5-3.5" />
    </>
  ),
  cloudOff: (
    <>
      <path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96 6 6 0 0 1 1.7-2.84M10.6 4.6A6 6 0 0 1 18 9a4.5 4.5 0 0 1 2.6 8.1M17.5 18.5H7" />
      <path d="M3 3l18 18" />
    </>
  ),
  cloudAlert: (
    <>
      <path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9.5z" />
      <path d="M12 10v3M12 15.8v.2" />
    </>
  ),
  /** Arrows round in a circle: syncing. */
  syncing: (
    <>
      <path d="M20 12a8 8 0 0 1-14.2 5" />
      <path d="M4 12a8 8 0 0 1 14.2-5" />
      <path d="M18.5 3v4h-4M5.5 21v-4h4" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  minus: <path d="M5 12h14" />,
  settings: (
    <>
      <path d="M4 7h8M18 7h2M4 17h2M12 17h8" />
      <circle cx="15" cy="7" r="2.5" />
      <circle cx="9" cy="17" r="2.5" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="M15 15l5 5" />
    </>
  ),
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  list: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  up: <path d="M6 15l6-6 6 6" />,
  down: <path d="M6 9l6 6 6-6" />,
  next: <path d="M9.5 5.5L16 12l-6.5 6.5" />,
  /** A speaker struck through: a track muted. */
  speakerOff: (
    <>
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      <path d="M16 9.5l5 5M21 9.5l-5 5" />
    </>
  ),
  headphones: (
    <>
      <path d="M4 15v-3a8 8 0 0 1 16 0v3" />
      <rect x="3.5" y="14" width="4" height="6.5" rx="1.5" />
      <rect x="16.5" y="14" width="4" height="6.5" rx="1.5" />
    </>
  ),
  drum: (
    <>
      <ellipse cx="12" cy="10" rx="8" ry="3" />
      <path d="M4 10v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7M8 3.5l4 6.5M16 3.5l-4 6.5" />
    </>
  ),
  /** A sound wave: the song's recording. */
  wave: <path d="M4 10.5v3M8 7v10M12 4v16M16 8v8M20 10.5v3" />,
  /** Faders: a mix. */
  sliders: (
    <>
      <path d="M6 4v16M12 4v16M18 4v16" />
      <path d="M4 14.5h4M10 8.5h4M16 16.5h4" strokeWidth="2.6" />
    </>
  ),
  guitar: (
    <>
      <path d="M13.5 10.5L20 4M18.5 2.5l3 3" />
      <path d="M12.5 8.5c-1.6-.9-3.4-.5-4.1 1-.4.8-1.1 1.2-2 1.3-1.9.2-3.4 1.6-3.4 3.6 0 3.3 3.3 6.6 6.6 6.6 2 0 3.4-1.5 3.6-3.4.1-.9.5-1.6 1.3-2 1.5-.7 1.9-2.5 1-4.1" />
      <path d="M8 13l3 3" />
    </>
  ),
  /** A bass clef: the bass. */
  bass: (
    <>
      <path d="M5 9a4.5 4.5 0 0 1 9 0c0 5-4.5 8.5-9 11" />
      <circle cx="6" cy="9.3" r="1.4" fill="currentColor" />
      <path d="M18 7.5h.01M18 12.5h.01" strokeWidth="3" />
    </>
  ),
  keys: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M8 13v6M12 5v14M16 13v6" />
      <path d="M6.6 5h2.8v8H6.6zM14.6 5h2.8v8h-2.8z" fill="currentColor" stroke="none" />
    </>
  ),
  /** A singer's microphone. */
  voice: (
    <>
      <circle cx="15" cy="9" r="4.5" />
      <path d="M11.8 12.2L4 20" strokeWidth="2.6" />
      <path d="M12 6l6 6" />
    </>
  ),
  /** A square wave. */
  synth: <path d="M3 15h3V9h4v6h4V9h4v6h3" />,
  /** A trumpet. */
  brass: (
    <>
      <path d="M3 10.5v3M3 12h9" />
      <path d="M12 10v4l8.5 4V6z" />
      <path d="M6 12v3.5h4V12" />
    </>
  ),
  /** A clarinet. */
  wind: (
    <>
      <path d="M12 2.5v13.5" strokeWidth="3.5" />
      <path d="M8.5 16h7l1.5 5H7z" />
      <path d="M16.5 5.5h.01M16.5 9h.01M16.5 12.5h.01" strokeWidth="2.6" />
    </>
  ),
  /** A violin. */
  strings: (
    <>
      <path d="M12 2.5v4.5" />
      <path d="M9.5 7C8 7 7 8.2 7 9.6c0 1 .6 1.6.6 2.4S6.5 13.6 6.5 15.3C6.5 18.2 9 21 12 21s5.5-2.8 5.5-5.7c0-1.7-1.1-2.5-1.1-3.3s.6-1.4.6-2.4C17 8.2 16 7 14.5 7z" />
      <path d="M12 7v10.5M10.3 15.5h3.4" />
    </>
  ),
  keyboard: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M7 10h.01M11 10h.01M15 10h.01M17 10h.01M7 14h.01M17 14h.01M10 14h4" strokeWidth="2.2" />
    </>
  ),
} as const

export type IconName = keyof typeof paths

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  )
}
