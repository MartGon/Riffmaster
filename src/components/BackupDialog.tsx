import { useEffect, useId, useRef, useState } from 'react'
import {
  BackupError,
  type BackupContents,
  type BackupSummary,
  backupSummary,
  makeBackup,
  readBackup,
  type RestoreReport,
  restoreBackup,
} from '../library/backup'
import { useModal } from '../lib/useModal'
import { downloadFile } from '../practice/takeFile'
import { Icon } from './Icon'

const LAST_KEY = 'riffmaster.lastBackup'

/** When this device last made a backup, if it remembers. */
function lastBackup(): number | null {
  try {
    const value = Number(localStorage.getItem(LAST_KEY))
    return Number.isFinite(value) && value > 0 ? value : null
  } catch {
    return null
  }
}

function rememberBackup(at: number): void {
  try {
    localStorage.setItem(LAST_KEY, String(at))
  } catch {
    // Without storage the date is not shown next time; the backup itself is made.
  }
}

const day = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

function size(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "a, b and c". */
const join = (parts: string[]) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : (parts[0] ?? ''))

/** "12 tabs, 340 takes and 2 routines", leaving out what there is none of. */
function holds(summary: BackupSummary, recordings: boolean, songAudio: boolean): string {
  const parts = [
    count(summary.songs, 'tab', 'tabs'),
    songAudio && summary.songAudio > 0 ? count(summary.songAudio, 'song recording', 'song recordings') : '',
    summary.takes > 0 ? count(summary.takes, 'practice take', 'practice takes') : '',
    summary.routines > 0 ? count(summary.routines, 'routine', 'routines') : '',
    recordings && summary.recordings > 0 ? count(summary.recordings, 'recording of a take', 'recordings of takes') : '',
  ].filter(Boolean)
  return join(parts)
}

function reportText(report: RestoreReport): string {
  const added = [
    report.songsAdded > 0 ? count(report.songsAdded, 'tab', 'tabs') : '',
    report.songAudioAdded > 0 ? count(report.songAudioAdded, 'song recording', 'song recordings') : '',
    report.takesAdded > 0 ? count(report.takesAdded, 'practice take', 'practice takes') : '',
    report.routinesAdded > 0 ? count(report.routinesAdded, 'routine', 'routines') : '',
    report.recordingsAdded > 0 ? count(report.recordingsAdded, 'recording of a take', 'recordings of takes') : '',
  ].filter(Boolean)
  const sentences = [added.length > 0 ? `Added ${join(added)}.` : 'Nothing was missing: everything in the backup is already here.']
  if (report.songsHere > 0 && added.length > 0) {
    sentences.push(`${count(report.songsHere, 'tab was', 'tabs were')} already here and kept as ${report.songsHere === 1 ? 'it was' : 'they were'}.`)
  }
  if (report.recordingsLeftOut > 0 && report.recordingsAdded > 0) {
    sentences.push(`${count(report.recordingsLeftOut, 'recording was', 'recordings were')} left out, for want of room or because ${report.recordingsLeftOut === 1 ? 'it is' : 'they are'} already here.`)
  }
  if (report.damaged.length > 0) sentences.push(`Could not read ${report.damaged.join(', ')}: that part of the backup is damaged.`)
  return sentences.join(' ')
}

interface Props {
  /** A file chosen elsewhere, such as one dropped on the app, to restore. */
  initialFile: File | null
  /** Called after a restore added something, so the library is read again. */
  onRestored: () => Promise<void> | void
  onClose: () => void
}

type RestoreState =
  | { step: 'none' }
  | { step: 'reading' }
  | { step: 'ready'; contents: BackupContents; name: string }
  | { step: 'restoring' }
  | { step: 'done'; report: RestoreReport }

/** Saves the whole library to one file, and adds a saved one back. */
export function BackupDialog({ initialFile, onRestored, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const id = useId()
  const [summary, setSummary] = useState<BackupSummary | null>(null)
  const [withRecordings, setWithRecordings] = useState(true)
  const [withSongAudio, setWithSongAudio] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState<number | null>(lastBackup)
  const [restore, setRestore] = useState<RestoreState>({ step: 'none' })
  const [problem, setProblem] = useState<string | null>(null)

  useModal(dialog)

  useEffect(() => {
    backupSummary().then(setSummary, () => setProblem('The library could not be read in this browser.'))
  }, [])

  const choose = async (file: File) => {
    setProblem(null)
    setRestore({ step: 'reading' })
    try {
      setRestore({ step: 'ready', contents: await readBackup(file), name: file.name })
    } catch (error) {
      setRestore({ step: 'none' })
      setProblem(error instanceof BackupError ? error.message : 'The file could not be read.')
    }
  }

  const first = useRef(initialFile)
  useEffect(() => {
    if (first.current) void choose(first.current)
    first.current = null
  }, [])

  const download = async () => {
    setProblem(null)
    setSaving(true)
    try {
      const now = Date.now()
      const { blob, name } = await makeBackup({ recordings: withRecordings, songAudio: withSongAudio }, now)
      downloadFile(name, blob, 'application/zip')
      rememberBackup(now)
      setSaved(now)
    } catch (error) {
      setProblem(`The backup could not be made (${error instanceof Error ? error.message : String(error)}).`)
    }
    setSaving(false)
  }

  const start = async (contents: BackupContents) => {
    setProblem(null)
    setRestore({ step: 'restoring' })
    try {
      const report = await restoreBackup(contents)
      await onRestored()
      setRestore({ step: 'done', report })
      setSummary(await backupSummary())
    } catch (error) {
      setRestore({ step: 'none' })
      setProblem(`The backup could not be restored in this browser (${error instanceof Error ? error.message : String(error)}).`)
    }
  }

  const busy = saving || restore.step === 'reading' || restore.step === 'restoring'
  const empty = summary !== null && summary.songs === 0 && summary.routines === 0

  return (
    <dialog
      ref={dialog}
      className="dialog backup-dialog"
      aria-labelledby={`${id}-title`}
      aria-busy={busy}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
    >
      <h2 id={`${id}-title`}>Back up and restore</h2>

      <section aria-labelledby={`${id}-save`}>
        <h3 id={`${id}-save`}>Back up</h3>
        <p className="dialog-intro">
          Saves your tabs, their settings and lists, the practice history and routines in one file. Keep it somewhere other
          than this browser. The tabs inside it can also be opened on their own by unzipping it.
        </p>
        {summary && !empty && (
          <p className="backup-holds">
            {holds(summary, withRecordings, withSongAudio)} ·{' '}
            {size(summary.tabBytes + (withRecordings ? summary.recordingBytes : 0) + (withSongAudio ? summary.songAudioBytes : 0))}
          </p>
        )}
        {summary && summary.songAudio > 0 && (
          <label className="check">
            <input type="checkbox" checked={withSongAudio} disabled={busy} onChange={(event) => setWithSongAudio(event.target.checked)} />
            Include recordings of songs ({size(summary.songAudioBytes)})
          </label>
        )}
        {summary && summary.recordings > 0 && (
          <label className="check">
            <input type="checkbox" checked={withRecordings} disabled={busy} onChange={(event) => setWithRecordings(event.target.checked)} />
            Include recordings of takes ({size(summary.recordingBytes)})
          </label>
        )}
        <div className="backup-action">
          <button type="button" className="button primary" disabled={busy || !summary || empty} onClick={() => void download()}>
            <Icon name="down" />
            {saving ? 'Saving…' : 'Download backup'}
          </button>
          <span className="backup-when" role="status">
            {empty ? 'The library is empty.' : saved ? `Last backup from this device: ${day(saved)}` : 'No backup made on this device yet.'}
          </span>
        </div>
      </section>

      <section aria-labelledby={`${id}-restore`}>
        <h3 id={`${id}-restore`}>Restore</h3>
        <p className="dialog-intro">
          Adds what a backup holds and this device does not. Nothing here is replaced or removed: a tab that is already here
          keeps its settings and history.
        </p>
        <input
          ref={picker}
          type="file"
          accept=".zip,application/zip"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void choose(file)
          }}
        />
        {restore.step === 'ready' && (
          <p className="backup-holds" role="status">
            {restore.contents.createdAt > 0 ? `Backup from ${day(restore.contents.createdAt)}` : restore.name}:{' '}
            {holds(restore.contents.summary, true, true)}.
          </p>
        )}
        {restore.step === 'done' && (
          <p className="backup-holds" role="status">
            {reportText(restore.report)}
          </p>
        )}
        <div className="backup-action">
          <button type="button" className="button" disabled={busy} onClick={() => picker.current?.click()}>
            <Icon name="open" />
            {restore.step === 'reading' ? 'Reading…' : restore.step === 'ready' ? 'Choose another file' : 'Choose backup file'}
          </button>
          {(restore.step === 'ready' || restore.step === 'restoring') && (
            <button
              type="button"
              className="button primary"
              disabled={busy}
              onClick={() => restore.step === 'ready' && void start(restore.contents)}
            >
              {restore.step === 'restoring' ? 'Restoring…' : 'Restore'}
            </button>
          )}
        </div>
      </section>

      {problem && (
        <p className="dialog-error" role="alert">
          {problem}
        </p>
      )}
      <div className="dialog-buttons">
        <button type="button" className="button" disabled={busy} onClick={onClose}>
          Close
        </button>
      </div>
    </dialog>
  )
}
