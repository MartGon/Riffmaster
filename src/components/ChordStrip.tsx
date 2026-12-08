import type * as alphaTab from '@coderline/alphatab'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type ChordShape, nextPlaceOf, placeAt, trackChords } from '../chords/chords'
import { ChordDiagram } from './ChordDiagram'

interface Props {
  api: alphaTab.AlphaTabApi | null
  trackIndex: number | undefined
  /** Frets are counted from the capo, as the tab writes them. */
  capo: number
  /** Playback position in ticks. */
  tick: number
  /** Goes to a tick in a bar. */
  onJump: (bar: number, tick: number) => void
  /** A take or the trainer is under way, and the position is not to be moved. */
  locked: boolean
}

/** The chords as cards; drawn again only when the chord played or the song changes, not with every move. */
const Cards = memo(function Cards({
  chords,
  now,
  next,
  locked,
  onPick,
}: {
  chords: ChordShape[]
  now: number
  next: number
  locked: boolean
  onPick: (chord: number) => void
}) {
  return (
    <>
      {chords.map((shape, index) => (
        <button
          key={`${shape.name}|${shape.frets.join(',')}`}
          type="button"
          className="chord-card"
          data-now={index === now || undefined}
          data-next={index === next || undefined}
          aria-current={index === now ? 'true' : undefined}
          disabled={locked}
          title={`${shape.name}${index === now ? ', playing now' : index === next ? ', next' : ''}. Go to where it is played next.`}
          onClick={() => onPick(index)}
        >
          <span className="chord-name">{shape.name}</span>
          <ChordDiagram shape={shape} />
        </button>
      ))}
    </>
  )
})

/**
 * The chords of the shown track above the tab, in the order they first
 * come, with the one being played and the next one picked out.
 */
export function ChordStrip({ api, trackIndex, capo, tick, onJump, locked }: Props) {
  // The song's timing is worked out again with each new song, edit or track change.
  const [version, setVersion] = useState(0)
  useEffect(() => {
    if (!api) return
    const onLoaded = () => setVersion((count) => count + 1)
    api.midiLoaded.on(onLoaded)
    return () => api.midiLoaded.off(onLoaded)
  }, [api])
  const found = useMemo(() => {
    void version
    const track = api?.score?.tracks.find((item) => item.index === trackIndex)
    return api?.tickCache && track ? trackChords(api.tickCache, track) : { chords: [], places: [] }
  }, [api, trackIndex, version])

  const at = placeAt(found.places, tick)
  const now = at >= 0 ? found.places[at].chord : -1
  const following = at >= 0 ? found.places.slice(at + 1).find((place) => place.chord !== now) : found.places[0]
  const next = following?.chord ?? -1
  const named = found.chords.some((chord) => chord.source === 'file')

  // The chord being played stays in sight, without moving the page itself.
  const row = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = row.current
    const card = element?.querySelector<HTMLElement>('[data-now]')
    if (!element || !card) return
    const left = card.offsetLeft - element.offsetLeft
    if (left < element.scrollLeft || left + card.offsetWidth > element.scrollLeft + element.clientWidth) {
      element.scrollTo({ left: Math.max(0, left - 24), behavior: 'smooth' })
    }
  }, [now, found])

  const tickRef = useRef(tick)
  useEffect(() => {
    tickRef.current = tick
  })
  const places = found.places
  const onPick = useMemo(
    () => (chord: number) => {
      const place = nextPlaceOf(places, chord, tickRef.current)
      if (place) onJump(place.bar, place.tick)
    },
    [places, onJump],
  )

  return (
    <section className="chord-strip" aria-label="Chords">
      {found.chords.length === 0 ? (
        <p className="chord-empty">No chords in this track: it plays single notes, or chords this cannot name.</p>
      ) : (
        <>
          <span className="chord-source">
            {named ? 'Chords from the file' : 'Chords found in the tab'}
            {capo > 0 && <>, capo {capo}</>}
          </span>
          <div className="chord-row" ref={row}>
            <Cards chords={found.chords} now={now} next={next} locked={locked} onPick={onPick} />
          </div>
        </>
      )}
    </section>
  )
}
