import { type RefObject, useEffect, useRef } from 'react'

/** Opens a dialog as a modal when mounted, and gives the keyboard back to where it was when it goes. */
export function useModal(dialog: RefObject<HTMLDialogElement | null>): void {
  const before = useRef<Element | null>(null)
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    before.current ??= document.activeElement
    if (!element.open) element.showModal()
    return () => {
      const last = before.current
      // Asked a moment later, once the dialog is gone and only if nothing else took the keyboard.
      queueMicrotask(() => {
        if (element.isConnected) return
        if (document.activeElement === document.body && last instanceof HTMLElement && last.isConnected) last.focus()
      })
    }
  }, [dialog])
}
