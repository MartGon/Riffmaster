import { memo } from 'react'
import { type ChordShape, diagramFrets } from '../chords/chords'

const STRING_GAP = 11
const FRET_GAP = 14
const LEFT = 16
const TOP = 14
const RIGHT = 6

/** One chord as a guitarist's diagram: the strings upright, lowest on the left, and the frets across. */
export const ChordDiagram = memo(function ChordDiagram({ shape }: { shape: ChordShape }) {
  const strings = shape.frets.length
  const { first, count } = diagramFrets(shape.frets)
  const width = LEFT + (strings - 1) * STRING_GAP + RIGHT
  const height = TOP + count * FRET_GAP + 4
  const x = (string: number) => LEFT + string * STRING_GAP
  const y = (fret: number) => TOP + (fret - first + 0.5) * FRET_GAP
  const right = x(strings - 1)
  const described = shape.frets.map((fret) => (fret < 0 ? 'x' : String(fret))).join(' ')
  return (
    <svg className="chord-diagram" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${shape.name}: ${described}`}>
      {/* The nut, or the fret the diagram starts at. */}
      {first === 1 ? (
        <rect className="chord-nut" x={LEFT - 1} y={TOP - 3} width={right - LEFT + 2} height={3} />
      ) : (
        <text className="chord-first" x={LEFT - 4} y={TOP + FRET_GAP * 0.5 + 3.5} textAnchor="end">
          {first}
        </text>
      )}
      {Array.from({ length: count + 1 }, (_, i) => (
        <line key={`f${i}`} className="chord-line" x1={LEFT} x2={right} y1={TOP + i * FRET_GAP} y2={TOP + i * FRET_GAP} />
      ))}
      {shape.frets.map((_, string) => (
        <line key={`s${string}`} className="chord-line" x1={x(string)} x2={x(string)} y1={TOP} y2={TOP + count * FRET_GAP} />
      ))}
      {shape.barre && (
        <rect
          className="chord-dot"
          x={x(shape.barre.from) - 4}
          y={y(shape.barre.fret) - 4}
          width={right - x(shape.barre.from) + 8}
          height={8}
          rx={4}
        />
      )}
      {shape.frets.map((fret, string) => {
        if (fret < 0) {
          return (
            <text key={string} className="chord-open" x={x(string)} y={TOP - 5} textAnchor="middle">
              ×
            </text>
          )
        }
        if (fret === 0) return <circle key={string} className="chord-ring" cx={x(string)} cy={TOP - 8} r={3} />
        if (shape.barre && fret === shape.barre.fret && string >= shape.barre.from) return null
        return <circle key={string} className="chord-dot" cx={x(string)} cy={y(fret)} r={4} />
      })}
    </svg>
  )
})
