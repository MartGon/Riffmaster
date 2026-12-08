import { type ReactNode, useCallback, useId, useRef, useState } from 'react'
import { Icon } from './Icon'
import { useDismiss } from './useDismiss'

interface Props {
  /** How many of the controls inside are on. */
  on: number
  /** Playing or practising; the menu closes as it begins. */
  busy: boolean
  children: ReactNode
}

/** The controls a small screen has no room for, with their names. Choosing one closes it. */
export function MoreMenu({ on, busy, children }: Props) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const [wasBusy, setWasBusy] = useState(busy)
  if (busy !== wasBusy) {
    setWasBusy(busy)
    if (busy) setOpen(false)
  }

  const close = useCallback(() => setOpen(false), [])
  useDismiss(open, close, menu, button)

  return (
    <div
      className="more"
      ref={menu}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={button}
        type="button"
        className="toggle"
        title="More"
        aria-label={on > 0 ? `More, ${on} on` : 'More'}
        aria-expanded={open}
        aria-controls={`${id}-menu`}
        onClick={() => setOpen(!open)}
      >
        <Icon name="more" />
        <span className="toggle-label">More</span>
        {on > 0 && (
          <span className="more-on" aria-hidden="true">
            {on}
          </span>
        )}
      </button>
      {/* A tap beside the menu only closes it: it must not move the song as well. */}
      {open && <div className="more-backdrop" onClick={() => setOpen(false)} />}
      <div
        id={`${id}-menu`}
        className="more-menu"
        role="group"
        aria-label="More controls"
        hidden={!open}
        onClick={(event) => {
          if (!(event.target instanceof Element) || !event.target.closest('button')) return
          setOpen(false)
          // Pressed with the keyboard, which is left where the menu was.
          if (event.detail === 0) button.current?.focus()
        }}
      >
        {children}
      </div>
    </div>
  )
}
