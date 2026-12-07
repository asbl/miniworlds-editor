import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { clampWidth, effectiveWidths, loadWidths, PANEL_LIMITS, saveWidths, widthStyle, type Panel, type PanelWidths } from './layout'

/** The widths of the side columns: chosen by dragging a splitter, remembered in this browser. */
export function usePanelWidths() {
  const body = useRef<HTMLElement>(null)
  const [widths, setWidths] = useState<PanelWidths>(loadWidths)
  const [bodyWidth, setBodyWidth] = useState(0)
  // The stylesheet gives the world a narrower default on mid-size windows, so JS must not clamp against the
  // wide-window fallback. Measure the column that has no chosen width instead of guessing it.
  const [defaults, setDefaults] = useState<Record<Panel, number>>({ sidebar: PANEL_LIMITS.sidebar.fallback, world: PANEL_LIMITS.world.fallback })
  useLayoutEffect(() => {
    const el = body.current
    if (!el) return
    const measured = (selector: string) => el.querySelector<HTMLElement>(selector)?.getBoundingClientRect().width ?? 0
    setDefaults({
      sidebar: widths.sidebar === null ? measured('.sidebar') || PANEL_LIMITS.sidebar.fallback : PANEL_LIMITS.sidebar.fallback,
      world: widths.world === null ? measured('.world-panel') || PANEL_LIMITS.world.fallback : PANEL_LIMITS.world.fallback,
    })
  }, [bodyWidth, widths.sidebar, widths.world])
  useEffect(() => {
    const el = body.current
    if (!el || typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(() => setBodyWidth(el.clientWidth))
    observer.observe(el)
    setBodyWidth(el.clientWidth)
    return () => observer.disconnect()
  }, [])
  const first = useRef(true)
  const latest = useRef(widths)
  latest.current = widths
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const timer = setTimeout(() => saveWidths(widths), 300)
    return () => clearTimeout(timer)
  }, [widths])
  // a reload right after dragging must not lose the choice
  useEffect(() => {
    const flush = () => saveWidths(latest.current)
    window.addEventListener('pagehide', flush)
    return () => window.removeEventListener('pagehide', flush)
  }, [])

  const resize = useCallback((panel: Panel, px: number) => {
    const el = body.current
    const otherPanel: Panel = panel === 'sidebar' ? 'world' : 'sidebar'
    const other = el?.querySelector<HTMLElement>(otherPanel === 'sidebar' ? '.sidebar' : '.world-panel')
    const next = clampWidth(panel, px, el?.clientWidth ?? 1600, other?.getBoundingClientRect().width || defaults[otherPanel])
    setWidths((prev) => (prev[panel] === next ? prev : { ...prev, [panel]: next }))
  }, [defaults])
  const reset = useCallback((panel: Panel) => setWidths((prev) => ({ ...prev, [panel]: null })), [])
  const shown = effectiveWidths(widths, bodyWidth, defaults)
  const current = (panel: Panel) => shown[panel] ?? defaults[panel]
  return { body, style: widthStyle(shown), resize, reset, current }
}
