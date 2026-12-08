import { type RefObject, useEffect, useRef } from 'react'

/** Opens a dialog as a modal when mounted, and gives the keyboard back to where it was when it goes. */
export function useModal(dialog: RefObject<HTMLDialogElement | null>): void {
  const before = useRef<Element | null>(null)
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    before.current ??= document.activeElement
    if (!element.open) element.showModal()
    // A modal puts the keyboard on its first control. On a touch screen a text
    // field there would bring up the on-screen keyboard over the dialog before
    // it has been read, so the dialog itself takes the focus instead.
    if (matchMedia('(pointer: coarse)').matches && element.contains(document.activeElement) && isTextField(document.activeElement)) {
      element.setAttribute('tabindex', '-1')
      element.focus()
    }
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

function isTextField(element: Element | null): boolean {
  if (element instanceof HTMLTextAreaElement) return true
  return element instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'file', 'color'].includes(element.type)
}
