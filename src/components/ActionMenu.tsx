import { useCallback, useId, useRef, useState } from 'react'
import { Icon, type IconName } from './Icon'
import { useDismiss } from './useDismiss'

export interface MenuAction {
  icon: IconName
  name: string
  detail: string
  onClick: () => void
}

interface Props {
  icon: IconName
  label: string
  primary?: boolean
  disabled: boolean
  actions: MenuAction[]
}

/** A button that opens a menu of things to do, below it. */
export function ActionMenu({ icon, label, primary = false, disabled, actions }: Props) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const area = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setOpen(false), [])
  useDismiss(open, close, area, button)

  return (
    <div
      className="action-menu"
      ref={area}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={button}
        type="button"
        className={primary ? 'button primary' : 'button'}
        aria-expanded={open}
        aria-controls={`${id}-menu`}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <Icon name={icon} />
        {label}
        <Icon name="down" size={14} />
      </button>
      {/* A tap beside the menu only closes it: it must not open a song as well. */}
      {open && <div className="action-menu-backdrop" onClick={close} />}
      <div id={`${id}-menu`} className="action-menu-list" role="group" aria-label={label} hidden={!open}>
        {actions.map((action) => (
          <button
            key={action.name}
            type="button"
            className="count-in-choice"
            onClick={() => {
              setOpen(false)
              // The dialog this opens gives the focus back to where it was, which must still be shown.
              button.current?.focus()
              action.onClick()
            }}
          >
            <Icon name={action.icon} />
            <span>
              <strong>{action.name}</strong>
              <small>{action.detail}</small>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
