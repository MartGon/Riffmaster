import { useCallback, useId, useRef, useState } from 'react'
import type { CountIn } from '../lib/prefs'
import { Icon, type IconName } from './Icon'
import { useDismiss } from './useDismiss'

const CHOICES: { mode: CountIn; icon: IconName; name: string; detail: string }[] = [
  { mode: 'off', icon: 'countIn', name: 'Off', detail: 'The song starts at once.' },
  { mode: 'clicks', icon: 'countIn', name: 'Clicks', detail: 'A bar of beats before the song starts.' },
  {
    mode: 'bar',
    icon: 'leadIn',
    name: 'The bar before',
    detail: 'Selected bars start one bar early, and that bar is not scored. Without a selection, clicks.',
  },
]

interface Props {
  mode: CountIn
  disabled: boolean
  /** Playing or practising; the menu closes as it begins. */
  busy: boolean
  onChange: (mode: CountIn) => void
}

/** What comes before the song when Play is pressed, chosen from a menu above the button. */
export function CountInMenu({ mode, disabled, busy, onChange }: Props) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const area = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setOpen(false), [])
  useDismiss(open, close, area, button)
  const [wasBusy, setWasBusy] = useState(busy)
  if (busy !== wasBusy) {
    setWasBusy(busy)
    if (busy) setOpen(false)
  }
  const chosen = CHOICES.find((choice) => choice.mode === mode) ?? CHOICES[0]

  return (
    <div
      className="count-in"
      ref={area}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={button}
        type="button"
        className={mode === 'off' ? 'toggle' : 'toggle on'}
        title={`Count-in: ${chosen.name.toLowerCase()} (C)`}
        aria-keyshortcuts="C"
        aria-expanded={open}
        aria-controls={`${id}-menu`}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <Icon name={chosen.icon} />
        <span className="toggle-label">Count-in</span>
      </button>
      {/* A tap beside the menu only closes it: it must not move the song as well. */}
      {open && <div className="more-backdrop" onClick={() => setOpen(false)} />}
      <div id={`${id}-menu`} className="count-in-menu" role="radiogroup" aria-label="Count-in" hidden={!open}>
        {CHOICES.map((choice) => (
          <button
            key={choice.mode}
            type="button"
            role="radio"
            aria-checked={choice.mode === mode}
            className="count-in-choice"
            onClick={(event) => {
              onChange(choice.mode)
              setOpen(false)
              // Pressed with the keyboard, which is left where the menu was.
              if (event.detail === 0) button.current?.focus()
            }}
          >
            <Icon name={choice.icon} />
            <span>
              <strong>{choice.name}</strong>
              <small>{choice.detail}</small>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
