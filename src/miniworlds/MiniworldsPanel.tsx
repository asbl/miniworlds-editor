import { count, t, useLang } from '../i18n'
import { Menu, type MenuItem } from '../ui/Menu'
import type { MiniworldsController, MiniworldsState } from './controller'
import { SPEED_MAX, SPEED_MIN, speedLabel } from './scenario'
import { saveWorldDialog } from './worldExport'

interface Props {
  controller: MiniworldsController
  state: MiniworldsState
  /** Restart the program (stop, then start again with the remembered start setup). */
  onReset: () => void
  /** Insert generated code at the editor's cursor. */
  onInsert: (code: string) => void
}

/** Controls under the world: Act / Run / Pause, Reset, speed, creating actors; start setup and "save the world" sit in the More menu. */
export function MiniworldsControls({ controller, state, onReset, onInsert }: Props) {
  useLang()
  const actorClasses = state.classes.filter((c) => c.is_actor)
  const steps = controller.setupSteps

  const setupItems: MenuItem[] = [
    { label: steps > 0 ? count('miniworlds.startStepsOne', 'miniworlds.startSteps', steps) : t('miniworlds.startEmpty'), disabled: true, onSelect: () => {} },
    { label: t('miniworlds.keep'), disabled: !state.active || !state.paused, onSelect: () => void controller.keepSetup() },
    { label: t('miniworlds.clear'), disabled: steps === 0, onSelect: () => (controller.clearSetup(), onReset()) },
    { label: t('miniworlds.saveWorld'), divider: true, disabled: !state.active, onSelect: () => void saveWorldDialog(controller, onInsert) },
  ]

  return (
    <div class="gf">
      <div class="mw-controls">
        <div class="mw-transport" role="group" aria-label={t('miniworlds.transport')}>
          <button type="button" disabled={!state.active || !state.paused} title={t('miniworlds.actHint')} onClick={() => void controller.act()}>
            {t('miniworlds.act')}
          </button>
          <button type="button" disabled={!state.active} class="primary-ish" title={t(state.paused ? 'miniworlds.runHint' : 'miniworlds.pauseHint')} onClick={() => void controller.togglePause()}>
            {state.paused ? `▶ ${t('miniworlds.run')}` : `❚❚ ${t('miniworlds.pause')}`}
          </button>
          <button type="button" onClick={onReset} disabled={!state.active} title={t('miniworlds.resetHint')} aria-label={t('miniworlds.reset')}>
            ↻ <span class="mw-long">{t('miniworlds.reset')}</span>
          </button>
        </div>
        <button
          type="button"
          class="mw-speed-button"
          disabled={!state.active}
          title={t('miniworlds.speedHint')}
          aria-label={t('miniworlds.speedValue', { speed: speedLabel(state.speedIndex) })}
          onClick={() => void controller.setSpeedIndex(state.speedIndex >= SPEED_MAX ? SPEED_MIN : state.speedIndex + 1)}
        >
          {speedLabel(state.speedIndex)}
        </button>
        <Menu label={`${t('miniworlds.more')} ▾`} title={t('miniworlds.moreTitle')} items={setupItems} align="right" />
      </div>

      {actorClasses.length > 0 && (
        <div class="mw-add" role="group" aria-label={t('miniworlds.classes')}>
          <span class="mw-label">{t('miniworlds.classes')}</span>
          <div class="mw-class-buttons">
            {actorClasses.map((c) => (
              <button
                type="button"
                key={c.name}
                aria-pressed={state.armed?.cls === c.name}
                title={t('miniworlds.newTitle', { cls: c.name })}
                disabled={!state.active}
                onClick={() => void controller.arm(state.armed?.cls === c.name ? null : c.name)}
              >
                {t('miniworlds.new', { cls: c.name })}
                {state.byClass[c.name] ? <span class="count"> {state.byClass[c.name]}×</span> : null}
              </button>
            ))}
          </div>
        </div>
      )}
      {state.armed && <div class="mw-armed">{t('miniworlds.armed', { cls: state.armed.cls })}</div>}
      {state.lateEdit && <div class="mw-note small muted mw-setup">{t('miniworlds.lateEdit')}</div>}
    </div>
  )
}
