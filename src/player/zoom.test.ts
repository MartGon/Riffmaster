import { describe, expect, it } from 'vitest'
import { clampZoom, zoomIn, zoomOut } from './zoom'

describe('zoom', () => {
  it('steps through the sizes', () => {
    expect(zoomIn(1)).toBe(1.1)
    expect(zoomOut(1)).toBe(0.9)
    expect(zoomIn(1.75)).toBe(2)
    expect(zoomOut(0.6)).toBe(0.5)
  })

  it('stops at the ends', () => {
    expect(zoomIn(2)).toBe(2)
    expect(zoomOut(0.5)).toBe(0.5)
  })

  it('goes to the next step from a size in between, as a pinch leaves', () => {
    expect(zoomIn(1.15)).toBe(1.25)
    expect(zoomOut(1.15)).toBe(1.1)
  })

  it('keeps a pinched size in range, to 5%', () => {
    expect(clampZoom(1.234)).toBe(1.25)
    expect(clampZoom(0.1)).toBe(0.5)
    expect(clampZoom(9)).toBe(2)
    expect(clampZoom(Number.NaN)).toBe(1)
  })
})
