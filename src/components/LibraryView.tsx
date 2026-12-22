import { type ReactNode, useEffect, useRef } from 'react'
import { allLists, songsInList } from '../library/lists'
import type { SongProgress } from '../practice/progress'
import type { Song } from '../library/types'
import { versionText } from '../lib/version'
import { Icon } from './Icon'

export type LibraryKind = 'all' | 'songs' | 'exercises'

function isExercise(song: Song): boolean {
  return song.artist === 'Exercise'
}

function ofKind(song: Song, kind: LibraryKind): boolean {
  return kind === 'all' || (kind === 'exercises') === isExercise(song)
}

interface Props {
  /** Null while the list is being read from storage. */
  songs: Song[] | null
  /** How far along each practised song is, keyed by song id. */
  progress: Map<string, SongProgress>
  /** Days in a row with practice, and minutes practised in the last seven days. */
  streak: number
  weekMinutes: number
  busy: boolean
  onOpen: (song: Song) => void
  onDelete: (song: Song) => void
  onAdd: () => void
  /** Starts a blank tab. */
  onNew: () => void
  /** Shows the built-in exercises. */
  onExercises: () => void
  onFindNote: () => void
  onChordSwap: () => void
  /** Looks for tabs on other sites. */
  onFindOnline: () => void
  /** Opens backing up and restoring the library. */
  onBackup: () => void
  /** Today's practice plan, shown above the list. */
  plan: ReactNode
  /** The list shown, or null for the whole library. */
  list: string | null
  onShowList: (name: string | null) => void
  /** Whether songs, exercises or both are shown. */
  kind: LibraryKind
  onShowKind: (kind: LibraryKind) => void
  /** Opens the lists of one song. */
  onEditLists: (song: Song) => void
  onMove: (list: string, song: Song, step: -1 | 1) => void
  /** Opens the songs of a list one after another, from the first. */
  onPlayList: (list: string) => void
  onRenameList: (list: string) => void
  onDeleteList: (list: string) => void
}

function formatOpened(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

function practiceText(progress: SongProgress | undefined): string {
  if (!progress) return ''
  const takes = progress.takes === 1 ? '1 take' : `${progress.takes} takes`
  return `${takes}, ${Math.round(progress.mastery * 100)}% learned`
}

/** The practice streak and this week's minutes, when there is something to say. */
function practiceLine(streak: number, minutes: number): string {
  const parts: string[] = []
  if (streak > 0) parts.push(streak === 1 ? 'Practised today or yesterday' : `${streak}-day practice streak`)
  if (minutes > 0) parts.push(`${minutes} min this week`)
  return parts.join(' · ')
}

/** A song's mastery as a thin bar under its name. */
function Mastery({ progress }: { progress: SongProgress }) {
  const percent = Math.round(progress.mastery * 100)
  return (
    <span
      className="mastery"
      // The row already says how much is learned.
      aria-hidden="true"
      title={`${percent}% learned: ${progress.mastered} of ${progress.total} bars clean at full tempo, ${progress.learning} still coming along`}
    >
      <span style={{ width: `${percent}%` }} />
    </span>
  )
}

export function LibraryView({
  songs,
  progress,
  streak,
  weekMinutes,
  busy,
  onOpen,
  onDelete,
  onAdd,
  onNew,
  onExercises,
  onFindNote,
  onChordSwap,
  onFindOnline,
  onBackup,
  plan,
  list: wanted,
  onShowList,
  kind: wantedKind,
  onShowKind,
  onEditLists,
  onMove,
  onPlayList,
  onRenameList,
  onDeleteList,
}: Props) {
  const practised = practiceLine(streak, weekMinutes)
  const rows = useRef<HTMLUListElement>(null)
  /** The move button last pressed, found again once the move is saved: saving disables it, and the keyboard would be lost. */
  const moved = useRef<{ id: string; step: -1 | 1 } | null>(null)
  useEffect(() => {
    const last = moved.current
    if (busy || !last || !rows.current) return
    moved.current = null
    const button = (step: number) => rows.current?.querySelector<HTMLButtonElement>(`[data-move="${CSS.escape(`${last.id}:${step}`)}"]`)
    const again = button(last.step)
    // At the end of the list the other way is the one left.
    ;(again && !again.disabled ? again : button(-last.step))?.focus()
  }, [busy, songs])
  if (songs === null) return <div className="library" />
  const lists = allLists(songs)
  // A list emptied here or on another device is gone.
  const list = wanted !== null && lists.some((item) => item.name === wanted) ? wanted : null
  const inList = list === null ? songs : songsInList(songs, list)
  const exercises = inList.filter(isExercise).length
  // The filter only helps when the library holds both kinds.
  const mixed = songs.some(isExercise) && songs.some((song) => !isExercise(song))
  const kind = mixed ? wantedKind : 'all'
  const shown = inList.filter((song) => ofKind(song, kind))

  if (songs.length === 0) {
    return (
      <div className="library library-empty">
        <p className="library-tagline">Master your favorite riffs, and then prove it.</p>
        <h1>Add a tab to start playing</h1>
        <p>Drop files here, or pick them from your device. They are saved in this browser.</p>
        <div className="library-buttons">
          <button type="button" className="button primary" disabled={busy} onClick={onAdd}>
            <Icon name="plus" />
            Add files
          </button>
          <button type="button" className="button" disabled={busy} onClick={onFindOnline}>
            <Icon name="search" />
            Find online
          </button>
          <button type="button" className="button" disabled={busy} onClick={onNew}>
            <Icon name="edit" />
            New tab
          </button>
          <button type="button" className="button" disabled={busy} onClick={onExercises}>
            <Icon name="exercise" />
            Exercises
          </button>
          <button type="button" className="button" disabled={busy} onClick={onFindNote}>
            <Icon name="target" />
            Find the note
          </button>
          <button type="button" className="button" disabled={busy} onClick={onChordSwap}>
            <Icon name="swap" />
            Chord swap
          </button>
        </div>
        <p className="hint">Guitar Pro 3 to 8 (.gp, .gpx, .gp5, .gp4, .gp3) and MusicXML</p>
        <div className="library-foot">
          <button type="button" className="link-button" disabled={busy} onClick={onBackup}>
            Restore a backup
          </button>
          <p className="app-version">{versionText()}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="library">
      <div className="library-head">
        <h1>
          Library
          <span className="library-count">
            {songs.length === 1 ? '1 tab' : `${songs.length} tabs`}
          </span>
        </h1>
        <div className="library-buttons">
          <button type="button" className="button" disabled={busy} onClick={onExercises}>
            <Icon name="exercise" />
            Exercises
          </button>
          <button type="button" className="button" disabled={busy} onClick={onFindNote}>
            <Icon name="target" />
            Find the note
          </button>
          <button type="button" className="button" disabled={busy} onClick={onChordSwap}>
            <Icon name="swap" />
            Chord swap
          </button>
          <button type="button" className="button" disabled={busy} onClick={onFindOnline}>
            <Icon name="search" />
            Find online
          </button>
          <button type="button" className="button" disabled={busy} onClick={onNew}>
            <Icon name="edit" />
            New tab
          </button>
          <button type="button" className="button primary" disabled={busy} onClick={onAdd}>
            <Icon name="plus" />
            Add files
          </button>
        </div>
      </div>
      {practised && <p className="library-streak">{practised}</p>}
      {plan}
      {(mixed || lists.length > 0) && (
        <div className="list-chips">
          {mixed && (
            <div className="chip-group" role="group" aria-label="Show">
              {(
                [
                  ['songs', 'Songs', inList.length - exercises, 'notation'],
                  ['exercises', 'Exercises', exercises, 'exercise'],
                ] as const
              ).map(([value, label, count, icon]) => {
                const other = value === 'songs' ? 'exercises' : 'songs'
                // Both ticked is everything; one of them always stays ticked.
                const on = kind !== other
                const only = kind === value
                return (
                  <label key={value} className="check-chip" title={only ? 'One kind always stays shown' : undefined}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => {
                        if (only) return
                        onShowKind(on ? other : 'all')
                      }}
                    />
                    {/* The same mark as the kind's rows in the list below. */}
                    <Icon name={icon} size={16} />
                    {label} <span className="list-count">{count}</span>
                  </label>
                )
              })}
            </div>
          )}
          {lists.length > 0 && (
            <div className="chip-group" role="group" aria-label="Lists">
              <button type="button" className="toggle" aria-pressed={list === null} onClick={() => onShowList(null)}>
                All tabs <span className="list-count">{songs.length}</span>
              </button>
              {lists.map((item) => (
                <button key={item.name} type="button" className="toggle" aria-pressed={list === item.name} onClick={() => onShowList(item.name)}>
                  {item.name} <span className="list-count">{item.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {list !== null && (
        <div className="list-head">
          <button type="button" className="button primary" disabled={busy} onClick={() => onPlayList(list)}>
            <Icon name="play" />
            Play through
          </button>
          <button type="button" className="button" disabled={busy} onClick={() => onRenameList(list)}>
            Rename
          </button>
          <button type="button" className="button" disabled={busy} onClick={() => onDeleteList(list)}>
            Delete list
          </button>
        </div>
      )}
      {shown.length === 0 && (
        <p className="songs-none">{kind === 'exercises' ? 'No exercises' : 'No songs'} {list === null ? 'in the library' : 'in this list'}.</p>
      )}
      <ul ref={rows} className="songs" aria-label={list ?? 'All tabs'}>
        {shown.map((song, index) => (
          <li key={song.id} className="song-row">
            <button type="button" className="song-open" onClick={() => onOpen(song)}>
              <span className={isExercise(song) ? 'song-tile exercise' : 'song-tile'} aria-hidden="true">
                <Icon name={isExercise(song) ? 'exercise' : 'notation'} />
              </span>
              <span className="song-text">
                <span className="song-row-title">{song.title}</span>
                <span className="song-row-meta">
                  {[
                    song.artist,
                    `Opened ${formatOpened(song.lastOpenedAt)}`,
                    practiceText(progress.get(song.id)),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                {progress.has(song.id) && <Mastery progress={progress.get(song.id)!} />}
              </span>
            </button>
            {/* Moving past hidden rows would look like nothing happened, so moves wait for the whole list. */}
            {list !== null && kind === 'all' && (
              <>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Move ${song.title} up`}
                  title="Earlier in the list"
                  data-move={`${song.id}:-1`}
                  disabled={busy || index === 0}
                  onClick={() => {
                    moved.current = { id: song.id, step: -1 }
                    onMove(list, song, -1)
                  }}
                >
                  <Icon name="up" />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Move ${song.title} down`}
                  title="Later in the list"
                  data-move={`${song.id}:1`}
                  disabled={busy || index === shown.length - 1}
                  onClick={() => {
                    moved.current = { id: song.id, step: 1 }
                    onMove(list, song, 1)
                  }}
                >
                  <Icon name="down" />
                </button>
              </>
            )}
            <button
              type="button"
              className="icon-button"
              aria-label={`Lists for ${song.title}`}
              title="Lists"
              disabled={busy}
              onClick={() => onEditLists(song)}
            >
              <Icon name="list" />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={`Remove ${song.title}`}
              title="Remove from library"
              onClick={() => onDelete(song)}
            >
              <Icon name="trash" />
            </button>
          </li>
        ))}
      </ul>
      <div className="library-foot">
        <button type="button" className="link-button" disabled={busy} onClick={onBackup}>
          Back up or restore the library
        </button>
        <p className="app-version">{versionText()}</p>
      </div>
    </div>
  )
}
