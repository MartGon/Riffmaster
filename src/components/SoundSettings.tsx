import { type ReactNode, useState } from 'react'
import { semitones } from '../lib/format'
import { loadPrefs, savePrefs } from '../lib/prefs'
import type { TrackInfo } from '../player/usePlayer'
import { tuningName } from '../tuner/tuning'
import { Icon } from './Icon'

interface Props {
  /** Whether the song's own recording plays, and which. */
  recording: 'band' | 'backing' | null
  masterVolume: number
  /** Semitones the song is shifted by. */
  pitch: number
  track: TrackInfo | undefined
  /** The player's capo and single strings, if set for the track. */
  setup: { capo?: number; strings?: number[] } | undefined
  children: ReactNode
}

/** The volume and the guitar's tuning, folded away: they are set once. What differs from the tab is said on the fold. */
export function SoundSettings({ recording, masterVolume, pitch, track, setup, children }: Props) {
  const [open, setOpen] = useState(() => loadPrefs().showSound)
  const said: string[] = []
  if (recording) said.push(recording === 'backing' ? 'recording without guitar' : 'recording')
  if (masterVolume !== 1) said.push(`volume ${Math.round(masterVolume * 100)}%`)
  if (pitch !== 0) {
    const tuning = track?.writtenTuning ?? []
    said.push(tuning.length > 0 ? tuningName(tuning.map((midi) => midi + pitch)) : semitones(pitch))
  }
  if (setup?.capo !== undefined) said.push(setup.capo === 0 ? 'no capo' : `capo ${setup.capo}`)
  if (setup?.strings) said.push('strings retuned')
  if (track && track.unplayable > 0) said.push(`${track.unplayable} ${track.unplayable === 1 ? 'note' : 'notes'} cannot be played`)

  return (
    <details
      className="sound-settings"
      open={open}
      onToggle={(event) => {
        // The string list inside folds too, and React passes its event up.
        if (event.target !== event.currentTarget || event.currentTarget.open === open) return
        setOpen(!open)
        savePrefs({ showSound: !open })
      }}
    >
      <summary>
        Sound and tuning <Icon name="down" size={12} />
        {said.length > 0 && <span className="sound-said">{said.join(', ')}</span>}
      </summary>
      {children}
    </details>
  )
}
