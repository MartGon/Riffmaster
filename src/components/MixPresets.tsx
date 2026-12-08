import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import { type MixChoice, type MixState, mixMatches } from '../player/mixes'
import { Icon, type IconName } from './Icon'
import { useDismiss } from './useDismiss'

interface Props {
  choices: MixChoice[]
  state: MixState
  /** The recording cannot be changed now (a take, or the editor): mixes that play it are not offered. */
  recordingLocked: boolean
  onPick: (choice: MixChoice) => void
  onSave: () => void
  onRemove: (name: string) => void
}

const ICONS: Record<string, IconName> = {
  full: 'tracks',
  'without-mine': 'speakerOff',
  'mine-alone': 'headphones',
  rhythm: 'drum',
  click: 'metronome',
}
const iconOf = (choice: MixChoice): IconName => (choice.saved ? 'sliders' : (ICONS[choice.id] ?? 'wave'))

/**
 * The mix being heard, in one line above the tracks; a click on it shows
 * the mixes to choose from: the app's own, made for the track shown, those
 * that play the song's recording, and those saved with the song.
 */
export function MixPresets({ choices, state, recordingLocked, onPick, onSave, onRemove }: Props) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const area = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setOpen(false), [])
  useDismiss(open, close, area, button)
  // Opened low in the side panel, the menu is scrolled up into sight.
  const menu = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (open) menu.current?.scrollIntoView({ block: 'nearest' })
  }, [open])

  const current = choices.filter((choice) => mixMatches(choice.change, state))
  // A saved mix the same as one of the app's says more: it is the one the player made.
  const shown = current.find((choice) => choice.saved) ?? current[0]
  const groups: [string, MixChoice[]][] = [
    ['Tab', choices.filter((choice) => !choice.saved && !choice.id.startsWith('recording'))],
    ['Recording', choices.filter((choice) => !choice.saved && choice.id.startsWith('recording'))],
    ['Saved with this song', choices.filter((choice) => choice.saved)],
  ]
  /** Leaves the focus where the menu was, when it was used with the keyboard. */
  const done = (detail: number) => {
    setOpen(false)
    if (detail === 0) button.current?.focus()
  }

  return (
    <div
      className="mixes"
      ref={area}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={button}
        type="button"
        className="mix-trigger"
        aria-expanded={open}
        aria-controls={`${id}-menu`}
        title="Set every track, the click and the recording in one go"
        onClick={() => setOpen(!open)}
      >
        <Icon name={shown ? iconOf(shown) : 'sliders'} size={16} />
        <span className="mix-label">Mix</span>
        <span className="mix-current">{shown?.name ?? 'Your own'}</span>
        <Icon name="down" size={12} />
      </button>
      {open && <div className="more-backdrop" onClick={() => setOpen(false)} />}
      <div ref={menu} id={`${id}-menu`} className="mix-menu" role="group" aria-label="Mixes" hidden={!open}>
        {groups.map(([name, items]) =>
          items.length === 0 ? null : (
            <div key={name} className="mix-group" role="radiogroup" aria-label={name}>
              {groups.filter(([, other]) => other.length > 0).length > 1 && <div className="mix-group-name">{name}</div>}
              {items.map((choice) => (
                <div key={choice.id} className="mix-row">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={current.includes(choice)}
                    className="mix-choice"
                    title={choice.title}
                    disabled={recordingLocked && choice.change.recording?.on === true}
                    onClick={(event) => {
                      onPick(choice)
                      done(event.detail)
                    }}
                  >
                    <Icon name={iconOf(choice)} size={16} />
                    <span>{choice.name}</span>
                  </button>
                  {choice.saved && (
                    <button type="button" className="mix-remove" aria-label={`Remove the mix ${choice.name}`} title="Remove this mix" onClick={() => onRemove(choice.name)}>
                      <Icon name="close" size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          ),
        )}
        <button
          type="button"
          className="mix-choice mix-save"
          title="Keep the mix you have now, under a name, with this song"
          onClick={(event) => {
            done(event.detail)
            onSave()
          }}
        >
          <Icon name="plus" size={16} />
          <span>Save this mix…</span>
        </button>
      </div>
    </div>
  )
}
