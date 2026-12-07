import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'

export interface MenuItem {
  label: string
  onSelect: () => void
  /** Visually separated group start. */
  divider?: boolean
  highlighted?: boolean
  disabled?: boolean
  checked?: boolean
  /** With `checked`: an on/off switch (menuitemcheckbox) instead of one of several choices (menuitemradio). */
  toggle?: boolean
  /** A caption between groups (not selectable). */
  heading?: boolean
  /** Tooltip. */
  title?: string
  /** Separate help action, usable without hovering or selecting the item. */
  help?: { label: string; onSelect: () => void | Promise<void> }
}

/** Small dropdown menu; closes on outside click, Escape and selection. */
export function Menu({ label, items, title, align = 'left' }: { label: ComponentChildren; items: MenuItem[]; title?: string; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: 0, top: 0 })

  const close = () => {
    setOpen(false)
    const trigger = root.current?.querySelector<HTMLButtonElement>('.menu-button')
    if (trigger?.isConnected) trigger.focus()
  }

  // Fixed positioning with a measured, clamped place: a long menu must not run off a narrow screen.
  useLayoutEffect(() => {
    if (!open || !box.current) return
    const trigger = root.current?.querySelector<HTMLElement>('.menu-button')
    if (!trigger) return
    const from = trigger.getBoundingClientRect()
    const w = box.current.offsetWidth
    const h = box.current.offsetHeight
    const left = Math.max(8, Math.min(align === 'right' ? from.right - w : from.left, innerWidth - w - 8))
    const below = from.bottom + 2
    const top = below + h > innerHeight - 8 && from.top - h - 2 > 8 ? from.top - h - 2 : below
    setPos({ left, top })
    box.current.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus()
  }, [open, align])

  useEffect(() => {
    if (!open) return
    const away = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close()
    // the fixed menu would otherwise stay where it was opened; scrolling inside it is fine
    const moved = (e: Event) => !box.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    document.addEventListener('scroll', moved, true)
    window.addEventListener('resize', moved)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', esc)
      document.removeEventListener('scroll', moved, true)
      window.removeEventListener('resize', moved)
    }
  }, [open])

  const keys = (event: KeyboardEvent) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const buttons = Array.from(box.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? [])
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (at + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
    buttons[next]?.focus()
  }

  return (
    <div class="menu" ref={root}>
      <button type="button" class="menu-button" aria-haspopup="menu" aria-expanded={open} title={title} onClick={() => (open ? close() : setOpen(true))}>
        {label}
      </button>
      {open && (
        <div
          ref={box}
          class={`menu-items ${items.some((item) => item.help) ? 'with-help' : ''}`}
          role="menu"
          style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
          onKeyDown={keys}
        >
          {items.map((item) =>
            item.heading ? (
              <div class="menu-heading" role="presentation" key={item.label}>
                {item.label}
              </div>
            ) : (
              <div class={item.help ? 'menu-item-with-help' : undefined} role="none" key={item.label}>
                <button
                  type="button"
                  role={item.checked === undefined ? 'menuitem' : item.toggle ? 'menuitemcheckbox' : 'menuitemradio'}
                  aria-checked={item.checked}
                  class={[item.divider && 'divider', item.highlighted && 'highlighted'].filter(Boolean).join(' ')}
                  disabled={item.disabled}
                  title={item.title}
                  onClick={() => {
                    close()
                    item.onSelect()
                  }}
                >
                  <span class="check">{item.checked ? '✓' : ''}</span>
                  {item.label}
                </button>
                {item.help && (
                  <button
                    type="button"
                    role="menuitem"
                    class="menu-help"
                    aria-label={item.help.label}
                    title={item.help.label}
                    onClick={async () => {
                      close()
                      try {
                        await item.help?.onSelect()
                      } finally {
                        root.current?.querySelector<HTMLButtonElement>('.menu-button')?.focus()
                      }
                    }}
                  >
                    <span aria-hidden="true">?</span>
                  </button>
                )}
              </div>
            ),
          )}
        </div>
      )}
    </div>
  )
}
