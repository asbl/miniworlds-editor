import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState, useId } from 'preact/hooks'
import { t, useLang } from '../i18n'
import { contextMenuButton, openContextMenu } from './ContextMenu'
import { linkify, type TraceLocation } from '../runtime/traceback'
import type { ConsoleLine } from '../runtime/runner'
import { helpHref } from '../api/manual'
import { useHelpTopics } from '../api/useApi'

/** Program output; `File "/project/x.py", line N` in tracebacks jumps to the code. */
export function Console({
  lines,
  onClear,
  onJump,
  waiting,
  onAnswer,
  onReport,
  disclosure,
  sources,
  headless,
}: {
  lines: readonly ConsoleLine[]
  onClear: () => void
  onJump?: (location: TraceLocation) => void
  /** The program waits in `input()`: show a field for the line. */
  waiting?: { id: string; prompt: string } | null
  onAnswer?: (text: string) => void
  /** Copy a report for the teacher (versions, program, console). */
  onReport?: () => void
  disclosure?: { open: boolean; toggle: () => void }
  sources?: ComponentChildren
  /** Tabs above provide the header: no toggle row of its own. */
  headless?: boolean
}) {
  const lang = useLang()
  const topics = useHelpTopics()
  const logId = useId()
  const [expanded, setExpanded] = useState(() => !!waiting || lines.some((line) => line.kind !== 'system'))
  const lastOutput = disclosure ? undefined : lines.findLast((line) => line.kind !== 'system')
  useEffect(() => {
    if (disclosure) return
    if (lastOutput || waiting) setExpanded(true)
    else setExpanded(false)
  }, [!!disclosure, lastOutput?.id, waiting?.id])
  const open = !!waiting || (disclosure?.open ?? expanded)
  const box = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const el = box.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [lines, waiting, open])

  useEffect(() => {
    if (waiting && open) field.current?.focus()
  }, [waiting?.id, open])

  return (
    <section class={open ? 'console' : 'console collapsed'} aria-label={t('console.title')}>
      {!headless && (
        <div class="console-head">
          <button type="button" class="console-toggle" aria-expanded={open} aria-controls={logId} disabled={!!waiting} onClick={disclosure?.toggle ?? (() => setExpanded(!open))}>
            <span aria-hidden="true">{open ? '▾' : '▸'}</span> {t('console.title')}
          </button>
          <span class="console-actions">
            {open && <button type="button" onClick={onClear} disabled={lines.length === 0}>{t('console.clear')}</button>}
            {onReport && <button type="button" aria-label={t('console.actions')} {...contextMenuButton(({ clientX, clientY, trigger }) => {
              openContextMenu(clientX, clientY, [{ text: t('console.report'), run: onReport }], trigger)
            })}>⋯</button>}
          </span>
        </div>
      )}
      {open && sources}
      <div
        class="console-lines"
        id={logId}
        hidden={!open}
        ref={box}
        role="log"
        aria-live="polite"
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24 // follow the output unless the user scrolled up
        }}
      >
        {lines.length === 0 && <p class="console-empty">{t('console.empty')}</p>}
        {lines.map((line) => {
          // a hint about an error links to the manual section that explains it
          const href = helpHref(topics, line.topic, lang)
          return (
            <div key={line.id} class={`line ${line.kind}`}>
              {linkify(line.text).map((segments, row) => (
                <div key={row}>
                  {segments.map((seg, i) =>
                    seg.link && onJump ? (
                      <button type="button" class="trace-link" key={i} title={t('console.jump')} onClick={() => onJump(seg.link as TraceLocation)}>
                        {seg.text}
                      </button>
                    ) : (
                      <span key={i}>{seg.text}</span>
                    ),
                  )}
                </div>
              ))}
              {!!line.count && line.count > 1 && <span class="line-count">{t('console.repeat', { n: line.count })}</span>}
              {href && (
                <a class="line-manual" href={href} target="_blank" rel="noreferrer" title={t('run.hintManualTitle')}>
                  {t('run.hintManual')}
                </a>
              )}
            </div>
          )
        })}
        {waiting && (
          <form
            class="console-input"
            onSubmit={(e) => {
              e.preventDefault()
              const input = field.current
              if (!input) return
              const text = input.value
              input.value = ''
              onAnswer?.(text)
            }}
          >
            <label for="console-field">{waiting.prompt || t('console.input')}</label>
            <input id="console-field" ref={field} type="text" autocomplete="off" autocapitalize="off" spellcheck={false} />
          </form>
        )}
      </div>
    </section>
  )
}
