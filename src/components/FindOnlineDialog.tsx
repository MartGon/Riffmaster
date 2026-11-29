import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { siteLink, TAB_SITES } from '../lib/tabSites'
import { Icon } from './Icon'

interface Props {
  /** Opens the file picker, for the file just downloaded. */
  onAdd: () => void
  onClose: () => void
}

/** Looks for a song on tab sites, each opened in a tab of its own; what is downloaded there is added here. */
export function FindOnlineDialog({ onAdd, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const sites = useRef<HTMLUListElement>(null)
  const id = useId()
  const [query, setQuery] = useState('')

  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
  }, [])

  // Enter goes on to the sites rather than choosing one.
  const submit = (event: FormEvent) => {
    event.preventDefault()
    sites.current?.querySelector('a')?.focus()
  }

  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <form role="search" onSubmit={submit}>
        <h2 id={`${id}-title`}>Find online</h2>
        <label className="field">
          <span>Song and artist</span>
          <input type="search" name="query" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <ul ref={sites} className="tab-sites">
          {TAB_SITES.map((site, index) => (
            <li key={site.name}>
              <a
                className="button"
                href={siteLink(site, query)}
                target="_blank"
                rel="noopener noreferrer"
                aria-describedby={`${id}-${index}`}
              >
                <Icon name="search" />
                {query.trim() ? `Search ${site.name}` : `Open ${site.name}`}
                <span className="visually-hidden"> (opens a new tab)</span>
              </a>
              <span id={`${id}-${index}`} className="tab-site-hint">
                {site.hint}
              </span>
            </li>
          ))}
        </ul>
        <p className="dialog-intro">Download a Guitar Pro or MusicXML file there, then add it here.</p>
        <div className="dialog-buttons">
          <button type="button" className="button" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => {
              onClose()
              onAdd()
            }}
          >
            Add downloaded file
          </button>
        </div>
      </form>
    </dialog>
  )
}
