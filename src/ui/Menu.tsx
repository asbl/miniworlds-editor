import type { ComponentChildren } from 'preact'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'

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
  const [open, setOpen] = useState<false | 'first' | 'last'>(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLDivElement>(null)

  const close = () => {
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }

  // Fixed positioning with a measured, clamped place: a long menu must not run off a narrow screen.
  useLayoutEffect(() => {
    const menu = box.current
    if (!open || !menu || !trigger.current) return
    const from = trigger.current.getBoundingClientRect()
    const margin = 8
    const below = from.bottom + 2
    const above = from.top - 2
    const spaceBelow = Math.max(0, innerHeight - margin - below)
    const spaceAbove = Math.max(0, above - margin)
    const opensAbove = menu.offsetHeight > spaceBelow && spaceAbove > spaceBelow
    const available = opensAbove ? spaceAbove : spaceBelow
    menu.style.maxHeight = `min(70vh, ${available}px)`
    const width = menu.offsetWidth
    const left = align === 'right' ? from.right - width : from.left
    menu.style.left = `${Math.max(margin, Math.min(left, innerWidth - width - margin))}px`
    menu.style.top = `${opensAbove ? above - menu.offsetHeight : below}px`
    const buttons = menu.querySelectorAll<HTMLButtonElement>('button:not([disabled])')
    buttons[open === 'last' ? buttons.length - 1 : 0]?.focus()
    // the first entry is what the reader should see first, not the group caption above it scrolled out of view
    if (open === 'first') menu.scrollTop = 0
  }, [open, align])

  useLayoutEffect(() => {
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

  // Only a menu with switches or choices needs the column in front of its labels.
  const checks = items.some((item) => item.checked !== undefined)

  return (
    <div class="menu" ref={root} onFocusOut={(event) => {
      if (!root.current?.contains(event.relatedTarget as Node | null)) setOpen(false)
    }}>
      <button ref={trigger} type="button" class="menu-button" aria-haspopup="menu" aria-expanded={!!open} tabIndex={open ? -1 : undefined} title={title}
        onClick={() => (open ? close() : setOpen('first'))}
        onKeyDown={(event) => {
          if (open || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
          event.preventDefault()
          setOpen(event.key === 'ArrowUp' ? 'last' : 'first')
        }}>
        {label}
      </button>
      {open && (
        <div
          ref={box}
          class={`menu-items ${items.some((item) => item.help) ? 'with-help' : ''}`}
          role="menu"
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
                  tabIndex={-1}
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
                  {checks && <span class="check">{item.checked ? '✓' : ''}</span>}
                  {item.label}
                </button>
                {item.help && (
                  <button
                    type="button"
                    tabIndex={-1}
                    role="menuitem"
                    class="menu-help"
                    aria-label={item.help.label}
                    title={item.help.label}
                    onClick={async () => {
                      close()
                      try {
                        await item.help?.onSelect()
                      } finally {
                        trigger.current?.focus()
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
