import type * as alphaTab from '@coderline/alphatab'
import { type RefObject, useEffect, useRef } from 'react'
import { MAX_ZOOM, MIN_ZOOM } from '../lib/prefs'
import { anchorAt, type ZoomAnchor } from './zoomAnchor'

/**
 * A pinch on the tab, or Ctrl and the scroll wheel (also a pinch on a
 * trackpad), changes the tab's size instead of the page's. While the
 * fingers move the drawing is stretched; once they lift, the tab is drawn
 * again at its new size, the place under the fingers staying where it was.
 */
export function usePinchZoom(
  api: alphaTab.AlphaTabApi | null,
  viewportRef: RefObject<HTMLElement | null>,
  scoreRef: RefObject<HTMLElement | null>,
  zoom: number,
  setZoom: (zoom: number, at?: ZoomAnchor | null) => void,
  enabled: boolean,
): void {
  const zoomRef = useRef(zoom)
  const setRef = useRef(setZoom)
  useEffect(() => {
    zoomRef.current = zoom
    setRef.current = setZoom
  })

  useEffect(() => {
    const viewport = viewportRef.current
    const score = scoreRef.current
    const wrap = score?.parentElement
    if (!api || !enabled || !viewport || !score || !wrap) return
    let gesture: { anchor: ZoomAnchor | null; factor: number } | null = null
    let settle = 0
    let fingersApart = 0

    /** A gesture begins at a point of the viewport, `ax` and `ay` from its top left. */
    const begin = (ax: number, ay: number) => {
      const view = viewport.getBoundingClientRect()
      const area = wrap.getBoundingClientRect()
      gesture = { anchor: anchorAt(api, viewport, score, ax, ay), factor: 1 }
      wrap.style.transformOrigin = `${view.left + ax - area.left}px ${view.top + ay - area.top}px`
    }
    const stretch = (factor: number) => {
      if (!gesture) return
      const base = zoomRef.current
      gesture.factor = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, base * factor)) / base
      wrap.style.transform = `scale(${gesture.factor})`
    }
    const finish = () => {
      const done = gesture
      gesture = null
      if (done) setRef.current(zoomRef.current * done.factor, done.anchor)
    }

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      if (!gesture) {
        const view = viewport.getBoundingClientRect()
        begin(event.clientX - view.left, event.clientY - view.top)
      }
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
      stretch((gesture?.factor ?? 1) * Math.exp(-delta / 400))
      window.clearTimeout(settle)
      settle = window.setTimeout(finish, 300)
    }
    const apart = (touches: TouchList) =>
      Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY)
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) return
      window.clearTimeout(settle)
      const view = viewport.getBoundingClientRect()
      const [a, b] = [event.touches[0], event.touches[1]]
      begin((a.clientX + b.clientX) / 2 - view.left, (a.clientY + b.clientY) / 2 - view.top)
      fingersApart = apart(event.touches)
    }
    const onTouchMove = (event: TouchEvent) => {
      if (!gesture || !fingersApart || event.touches.length !== 2) return
      event.preventDefault()
      stretch(apart(event.touches) / fingersApart)
    }
    const onTouchEnd = (event: TouchEvent) => {
      if (!fingersApart || event.touches.length >= 2) return
      fingersApart = 0
      finish()
    }
    // Safari's own pinch, which would zoom the page.
    const onGesture = (event: Event) => event.preventDefault()

    viewport.addEventListener('wheel', onWheel, { passive: false })
    viewport.addEventListener('touchstart', onTouchStart, { passive: true })
    viewport.addEventListener('touchmove', onTouchMove, { passive: false })
    viewport.addEventListener('touchend', onTouchEnd)
    viewport.addEventListener('touchcancel', onTouchEnd)
    viewport.addEventListener('gesturestart', onGesture)
    viewport.addEventListener('gesturechange', onGesture)
    return () => {
      window.clearTimeout(settle)
      if (gesture) wrap.style.transform = ''
      viewport.removeEventListener('wheel', onWheel)
      viewport.removeEventListener('touchstart', onTouchStart)
      viewport.removeEventListener('touchmove', onTouchMove)
      viewport.removeEventListener('touchend', onTouchEnd)
      viewport.removeEventListener('touchcancel', onTouchEnd)
      viewport.removeEventListener('gesturestart', onGesture)
      viewport.removeEventListener('gesturechange', onGesture)
    }
  }, [api, enabled, scoreRef, viewportRef])
}
