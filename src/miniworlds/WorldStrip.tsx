import { count, t, useLang } from '../i18n'
import type { MiniworldsController, MiniworldsState } from './controller'
import { saveWorldDialog } from './worldExport'

interface Props {
  controller: MiniworldsController
  state: MiniworldsState
  /** Insert generated code at the editor's cursor (missing on surfaces without an editor). */
  onInsert?: (code: string) => void
}

/**
 * The world's head above the class list: where it stands, how much of it is start setup, and the two steps that belong
 * to placing actors. The transport itself (Step, Continue, Reset) stays under the world.
 */
export function WorldStrip({ controller, state, onInsert }: Props) {
  useLang()
  const steps = controller.setupSteps
  return (
    <section class="world-strip" aria-label={t('miniworlds.stripLabel')}>
      <span class="world-strip-state">
        {`${state.paused ? t('miniworlds.pausedStatus') : t('run.state.running')} · ${t('miniworlds.frame', { n: state.frame })} · ${count('miniworlds.actorsOne', 'miniworlds.actors', state.actors)}`}
      </span>
      <span class="world-strip-setup">
        {steps > 0 ? count('miniworlds.startStepsOne', 'miniworlds.startSteps', steps) : t('miniworlds.startEmpty')}
      </span>
      <div class="world-strip-actions">
        <button type="button" disabled={!state.paused} onClick={() => void controller.keepSetup()}>
          {t('miniworlds.keep')}
        </button>
        <button type="button" onClick={() => void saveWorldDialog(controller, onInsert)}>
          {t('miniworlds.saveWorld')}
        </button>
      </div>
    </section>
  )
}
