import { useEffect, useRef } from 'preact/hooks'

/**
 * Opens a modal dialog on mount. On unmount it closes the dialog and gives the focus back to whatever opened it:
 * removing a `<dialog>` from the DOM alone leaves the focus on `<body>`.
 */
export function useModalDialog<T extends HTMLDialogElement = HTMLDialogElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (dialog && !dialog.open) dialog.showModal()
    return () => {
      if (dialog?.open) dialog.close()
      if (opener?.isConnected) opener.focus()
    }
  }, [])
  return ref
}
