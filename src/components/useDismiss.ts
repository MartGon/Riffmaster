import { type RefObject, useEffect } from 'react'

/**
 * Closes a popup menu when the pointer goes down outside `area`, or on
 * Escape, which gives the focus back to `button` if it was in the menu.
 * `close` must keep its identity between renders.
 */
export function useDismiss(open: boolean, close: () => void, area: RefObject<HTMLElement | null>, button: RefObject<HTMLButtonElement | null>) {
  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !area.current?.contains(event.target)) close()
    }
    // Before the page's own Escape (which closes panels): this press is the menu's.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      close()
      if (area.current?.contains(document.activeElement)) button.current?.focus()
    }
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open, close, area, button])
}
