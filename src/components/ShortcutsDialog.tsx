import { useId, useRef } from 'react'
import { keyLabel, type PedalKeys } from '../lib/pedal'
import { SHORTCUTS } from '../lib/shortcuts'
import { useModal } from '../lib/useModal'

interface Props {
  pedalKeys: PedalKeys
  onClose: () => void
}

/** The keys the player answers to. */
export function ShortcutsDialog({ pedalKeys, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  useModal(dialog)
  const pedal = [
    pedalKeys.play && `${keyLabel(pedalKeys.play)}: play or stop`,
    pedalKeys.restart && `${keyLabel(pedalKeys.restart)}: back to the start`,
    pedalKeys.next && `${keyLabel(pedalKeys.next)}: next section`,
  ].filter(Boolean)

  return (
    <dialog
      ref={dialog}
      className="dialog shortcuts-dialog"
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <h2 id={`${id}-title`}>Keyboard shortcuts</h2>
      <table className="shortcuts">
        <tbody>
          {SHORTCUTS.map((shortcut) => (
            <tr key={shortcut.what}>
              <th scope="row">
                {shortcut.keys.map((key, index) => (
                  <span key={key}>
                    {index > 0 && ' '}
                    <kbd>{key}</kbd>
                  </span>
                ))}
              </th>
              <td>{shortcut.what}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="dialog-intro">
        Ctrl and the scroll wheel, or a pinch, makes the tab bigger or smaller.
        {pedal.length > 0 && ` Foot pedal keys: ${pedal.join('; ')}.`}
      </p>
      <div className="dialog-buttons">
        <button type="button" className="button primary" onClick={onClose}>
          Done
        </button>
      </div>
    </dialog>
  )
}
