import { useEffect, useRef } from 'preact/hooks'

/**
 * Opens a modal dialog, closes it when `open` turns false or the element goes away, and gives the focus back to
 * whatever opened it: removing a `<dialog>` from the DOM alone leaves the focus on `<body>`.
 * A component that renders its `<dialog>` only while it is needed passes `open`, because the element does not exist
 * yet when the component mounts and a mount-only effect would never call `showModal()` (an unopened `<dialog>` is
 * `display: none`).
 */
export function useModalDialog<T extends HTMLDialogElement = HTMLDialogElement>(open = true) {
  const ref = useRef<T>(null)
  useEffect(() => {
    if (!open) return
    const dialog = ref.current
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (dialog && !dialog.open) dialog.showModal()
    return () => {
      const wasOpen = dialog?.open === true
      if (wasOpen) dialog.close()
      // `close()` hands the focus back by itself. Only a dialog whose element vanished with it leaves the focus on
      // `<body>`; and code that moves the focus on purpose while closing (the block dialog hands it to the editor)
      // must keep it.
      if (wasOpen && opener?.isConnected && (!document.activeElement || document.activeElement === document.body)) opener.focus()
    }
  }, [open])
  return ref
}
