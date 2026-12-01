import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { Icon } from './Icon'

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

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      if (menu.current?.contains(document.activeElement)) button.current?.focus()
    }
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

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
        aria-expanded={open}
        aria-controls={`${id}-menu`}
        onClick={() => setOpen(!open)}
      >
        <Icon name="more" />
        <span className="toggle-label">More</span>
        {on > 0 && (
          <span className="more-on">
            <span className="visually-hidden">, on: </span>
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
