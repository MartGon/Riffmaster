import { MAX_ZOOM, MIN_ZOOM } from '../lib/prefs'

/** The sizes the − and + buttons step through. */
export const ZOOM_STEPS = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2]

/** A zoom kept in range and rounded to 5%, as a pinch gives any size. */
export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(zoom * 20) / 20))
}

/** The next size up from `zoom`, or the largest. */
export function zoomIn(zoom: number): number {
  return ZOOM_STEPS.find((step) => step > zoom + 0.001) ?? MAX_ZOOM
}

/** The next size down from `zoom`, or the smallest. */
export function zoomOut(zoom: number): number {
  return ZOOM_STEPS.findLast((step) => step < zoom - 0.001) ?? MIN_ZOOM
}
