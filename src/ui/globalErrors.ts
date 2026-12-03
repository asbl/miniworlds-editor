import { t } from '../i18n'

let shown = false

/**
 * Last line of defence: a rejected promise or an exception outside the component tree (event handler, timer, worker
 * bridge) must not disappear in the console. The bar is deliberately non-blocking; the editor stays usable.
 */
export function watchGlobalErrors(): void {
  if (typeof window === 'undefined') return

  const show = (raw: string) => {
    const message = raw.trim()
    if (!message || /^ResizeObserver loop/.test(message) || /AbortError/.test(message)) return
    if (shown) return
    shown = true
    console.error('Unexpected editor error:', message)

    const bar = document.createElement('div')
    bar.className = 'notice error global-error'
    bar.setAttribute('role', 'alert')
    const text = document.createElement('span')
    text.textContent = `${t('fatal.unexpected')} ${message.length > 300 ? `${message.slice(0, 300)}…` : message}`
    const reload = document.createElement('button')
    reload.type = 'button'
    reload.className = 'primary'
    reload.textContent = t('fatal.reload')
    reload.addEventListener('click', () => location.reload())
    const close = document.createElement('button')
    close.type = 'button'
    close.textContent = t('collab.dismiss')
    close.addEventListener('click', () => bar.remove())
    bar.append(text, reload, close)
    document.body.prepend(bar)
  }

  window.addEventListener('error', (event) => {
    // failed subresource loads (an image, a script) have no message; the Service Worker fallback handles those
    if (event.message) show(event.message)
  })
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason as { message?: unknown } | undefined
    show(typeof reason?.message === 'string' ? reason.message : String(event.reason))
  })
}
