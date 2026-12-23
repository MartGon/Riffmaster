import { type RefObject, useEffect, useRef } from 'react'

/** How far a finger goes, in px, before it is clear which way. */
const SLOP_PX = 8
/** Let go beyond this share of the panel's width, it goes on the way it was moved. */
const FAR_ENOUGH = 0.35
/** So does one let go at this speed, in px per ms, however short the way. */
const FLICK = 0.35

/** Whether something under the finger uses a sideways move itself: a slider, or a strip scrolled away from its start. */
function takesSideways(target: EventTarget | null, area: HTMLElement, opening: boolean): boolean {
  if (!(target instanceof Element)) return true
  if (target.closest('input, select, textarea')) return true
  for (let e: Element | null = target; e && e !== area; e = e.parentElement) {
    if (e.scrollWidth <= e.clientWidth + 1 || !/auto|scroll/.test(getComputedStyle(e).overflowX)) continue
    // Swiped open, only what lies to the left is in the way; swiped shut, what lies to the right.
    if (opening ? e.scrollLeft > 1 : e.scrollLeft < e.scrollWidth - e.clientWidth - 1) return true
  }
  return false
}

/**
 * Opens the slide-over panel at the left with a swipe to the right anywhere
 * on `area`, and closes it with one to the left; the panel follows the
 * finger. Not only from the edge of the screen: there, phones keep the swipe
 * for going back.
 */
export function useSwipePanel(
  area: RefObject<HTMLElement | null>,
  panel: RefObject<HTMLElement | null>,
  open: boolean,
  setOpen: (open: boolean) => void,
  enabled: boolean,
): void {
  const openRef = useRef(open)
  useEffect(() => {
    openRef.current = open
  })

  useEffect(() => {
    const host = area.current
    const slider = panel.current
    if (!enabled || !host || !slider) return
    let drag: { x: number; y: number; open: boolean; width: number; moving: boolean; lastX: number; lastAt: number; speed: number } | null = null

    /** Hands the panel back to the style sheet, which slides it the rest of the way. */
    const release = () => {
      drag = null
      slider.style.transform = slider.style.visibility = slider.style.transition = ''
    }
    const onStart = (event: TouchEvent) => {
      // A second finger makes it a pinch.
      if (event.touches.length !== 1) return release()
      const open = openRef.current
      // On a page zoomed in, a finger moves the page.
      if ((window.visualViewport?.scale ?? 1) > 1.01 || takesSideways(event.target, host, !open)) return
      const { clientX: x, clientY: y } = event.touches[0]
      drag = { x, y, open, width: slider.offsetWidth, moving: false, lastX: x, lastAt: event.timeStamp, speed: 0 }
    }
    const onMove = (event: TouchEvent) => {
      if (!drag) return
      const { clientX: x, clientY: y } = event.touches[0]
      const moved = x - drag.x
      if (!drag.moving) {
        const down = Math.abs(y - drag.y)
        if (Math.hypot(moved, down) < SLOP_PX) return
        // Up or down, it scrolls; and the panel has only one way to go.
        if (Math.abs(moved) < down * 1.5 || moved > 0 === drag.open || !event.cancelable) {
          drag = null
          return
        }
        drag.moving = true
        slider.style.transition = 'none'
        slider.style.visibility = 'visible'
      }
      event.preventDefault()
      const ms = event.timeStamp - drag.lastAt
      // Evened out: single steps come at uneven times.
      if (ms > 0) drag.speed = (drag.speed + (x - drag.lastX) / ms) / 2
      drag.lastX = x
      drag.lastAt = event.timeStamp
      const shift = Math.max(-drag.width, Math.min(0, (drag.open ? 0 : -drag.width) + moved))
      slider.style.transform = `translateX(${shift}px)`
    }
    const onEnd = (event: TouchEvent) => {
      const done = drag
      if (!done) return
      release()
      if (!done.moving) return
      // Held still before it was let go, it is no flick.
      const speed = event.timeStamp - done.lastAt > 100 ? 0 : done.speed
      const way = done.open ? -1 : 1
      const share = ((done.lastX - done.x) * way) / done.width
      if (speed * way > FLICK || (share > FAR_ENOUGH && speed * way > -FLICK)) setOpen(!done.open)
    }

    host.addEventListener('touchstart', onStart, { passive: true })
    host.addEventListener('touchmove', onMove, { passive: false })
    host.addEventListener('touchend', onEnd)
    host.addEventListener('touchcancel', release)
    return () => {
      release()
      host.removeEventListener('touchstart', onStart)
      host.removeEventListener('touchmove', onMove)
      host.removeEventListener('touchend', onEnd)
      host.removeEventListener('touchcancel', release)
    }
  }, [area, panel, setOpen, enabled])
}
