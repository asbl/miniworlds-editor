import type { ComponentChildren } from 'preact'
import { useId, useState } from 'preact/hooks'
import { t, useLang } from '../i18n'
import type { ConsoleLine } from '../runtime/runner'
import type { TraceLocation } from '../runtime/traceback'
import type { TraceView } from '../trace/useTrace'
import { TracePanel } from '../trace/TracePanel'
import { Console } from './Console'
import { openContextMenu } from './ContextMenu'

/** What the drawer shows: none of its tabs, or one of them. */
export type DrawerTab = 'tasks' | 'console' | 'trace'

export interface TasksProps {
  items: string[]
  done: Record<string, boolean>
  onToggle: (index: number) => void
  /** The task is ticked automatically when the work is done. */
  hasCheck?: (index: number) => boolean
  /** Graded tips for a task that is not done yet: the first says where to look, the next what to type. */
  tips?: (index: number) => string[]
  /** The tasks are the editor's own ideas for this program. */
  ideas?: boolean
}

/** "Tip" under an open task: one tip at a time, the next on request; nothing when there is none. */
function TaskTip({ tips, n }: { tips: string[]; n: number }) {
  const [shown, setShown] = useState(0)
  if (tips.length === 0) return null
  const visible = Math.min(shown, tips.length)
  return (
    <div class="task-tip">
      {tips.slice(0, visible).map((tip, k) => (
        <p key={k} class="task-tip-text small" role="note" aria-label={t('tasks.tipLabel', { n })}>
          <span aria-hidden="true">💡 </span>
          {tip}
        </p>
      ))}
      {visible < tips.length ? (
        <button type="button" class="link-button small" aria-label={`${visible === 0 ? t('tasks.tip') : t('tasks.tipMore')} (${n})`} onClick={() => setShown(visible + 1)}>
          {visible === 0 ? t('tasks.tip') : t('tasks.tipMore')}
        </button>
      ) : (
        <button type="button" class="link-button small" aria-label={`${t('tasks.tipHide')} (${n})`} onClick={() => setShown(0)}>
          {t('tasks.tipHide')}
        </button>
      )}
    </div>
  )
}

interface WorldDrawerProps {
  /** The tab that is up, or 'closed' when the person put the drawer away. */
  active: DrawerTab | 'closed'
  /** The tabs in the order they are shown (tasks only when the project has some). */
  tabs: readonly DrawerTab[]
  /** Bring one tab up (keyboard navigation and the status effects). */
  onShow: (id: DrawerTab) => void
  /** A tab's own button: the same tab closes it again. */
  onToggle: (id: DrawerTab, open: boolean) => void
  tasks?: TasksProps
  lines: readonly ConsoleLine[]
  /** The program waits in `input()`: shown only while the panel is on screen. */
  waiting?: { id: string; prompt: string } | null
  onAnswer: (text: string) => void
  /** Clear one's own console. */
  onClear: () => void
  onJump: (location: TraceLocation) => void
  onReport?: () => void
  /** Somebody else's output is shown instead of one's own (working together). */
  watched?: { onClear: () => void } | null
  /** The choice between one's own and the others' consoles. */
  sources?: ComponentChildren
  trace?: TraceView
  traceRunning: boolean
}

/**
 * Console, tasks and the trace under the world: one drawer with a tab bar, whatever is open scrolls inside it, so the
 * panel above never moves.
 */
export function WorldDrawer({ active, tabs, onShow, onToggle, tasks, lines, waiting, onAnswer, onClear, onJump, onReport, watched, sources, trace, traceRunning }: WorldDrawerProps) {
  useLang()
  const id = useId()
  const tabId = (tab: DrawerTab) => `${id}-${tab}`
  const bodyId = `${id}-body`
  const consoleOpen = active === 'console'
  const tasksOpen = !!tasks?.items.length && active === 'tasks'
  const traceOpen = active === 'trace'
  const ignored = trace?.store.ignored().length ?? 0
  const focusTab = active === 'closed' ? 'console' : active
  const keys = (event: KeyboardEvent) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    if (waiting) return
    const at = Math.max(0, tabs.findIndex((tab) => tabId(tab) === (event.target as HTMLElement).id))
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (at + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
    const target = tabs[next]
    if (!target) return
    onShow(target)
    document.getElementById(tabId(target))?.focus()
  }
  return (
    <div class="world-bottom">
      <div class="world-bottom-head">
        <div class="world-tabs" role="tablist" aria-label={t('world.bottom')} onKeyDown={keys}>
          {tasks && tasks.items.length > 0 && (
            <button
              type="button"
              role="tab"
              id={tabId('tasks')}
              class="tasks-toggle"
              aria-selected={tasksOpen}
              aria-expanded={tasksOpen}
              aria-controls={bodyId}
              tabIndex={focusTab === 'tasks' ? 0 : -1}
              disabled={!!waiting}
              onClick={() => onToggle('tasks', tasksOpen)}
            >
              {t(tasks.ideas ? 'tasks.ideas' : 'tasks.title', { done: tasks.items.filter((_, i) => tasks.done[i]).length, total: tasks.items.length })}
            </button>
          )}
          <button
            type="button"
            role="tab"
            id={tabId('console')}
            aria-selected={consoleOpen}
            aria-expanded={consoleOpen}
            aria-controls={bodyId}
            tabIndex={focusTab === 'console' ? 0 : -1}
            aria-disabled={waiting ? true : undefined}
            onClick={() => onToggle('console', consoleOpen)}
          >
            {t('console.title')}
          </button>
          {trace && (
            <button
              type="button"
              role="tab"
              id={tabId('trace')}
              aria-selected={traceOpen}
              aria-expanded={traceOpen}
              aria-controls={bodyId}
              tabIndex={focusTab === 'trace' ? 0 : -1}
              disabled={!!waiting}
              onClick={() => onToggle('trace', traceOpen)}
            >
              {t('trace.title')}
              <span class="muted"> · {t('trace.count', { n: trace.store.list().length })}</span>
              {ignored > 0 && <span class="trace-warn" title={t('trace.ignoredTitle')}> · ⚠ {ignored}</span>}
            </button>
          )}
        </div>
        {(consoleOpen || (onReport && !watched)) && (
          <span class="world-tabs-actions">
            {consoleOpen && <button type="button" onClick={watched?.onClear ?? onClear} disabled={lines.length === 0}>{t('console.clear')}</button>}
            {onReport && !watched && (
              <button type="button" aria-label={t('console.actions')} aria-haspopup="menu" onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect()
                openContextMenu(rect.right, rect.bottom, [{ text: t('console.report'), run: onReport }])
              }}>⋯</button>
            )}
          </span>
        )}
      </div>
      <div class="world-tab-body" id={bodyId} role="tabpanel" aria-labelledby={tabId(focusTab)} hidden={active === 'closed'}>
        <Console
          headless
          lines={lines}
          onClear={watched ? watched.onClear : onClear}
          onJump={onJump}
          waiting={consoleOpen ? waiting : null}
          onAnswer={onAnswer}
          disclosure={{ open: consoleOpen, toggle: () => onToggle('console', consoleOpen) }}
          sources={sources}
        />
        {tasks && tasks.items.length > 0 && (
          <div class="tasks" hidden={!tasksOpen}>
            <ol>
              {tasks.items.map((text, i) => (
                <li key={i}>
                  <label>
                    <input type="checkbox" checked={!!tasks.done[i]} aria-label={t('tasks.itemDone', { n: i + 1 })} onChange={() => tasks.onToggle(i)} />
                    <span> {text}</span>
                    {tasks.hasCheck?.(i) && (
                      <span class="auto-check" title={t('tasks.auto')} aria-label={t('tasks.auto')}>
                        {' '}
                        ✦
                      </span>
                    )}
                  </label>
                  <TaskTip tips={tasks.tips?.(i) ?? []} n={i + 1} />
                </li>
              ))}
            </ol>
          </div>
        )}
        {traceOpen && trace && <TracePanel trace={trace} running={traceRunning} onJump={onJump} />}
      </div>
    </div>
  )
}
