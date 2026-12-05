import { useEffect, useState } from 'preact/hooks'
import { t, useLang } from '../i18n'
import type { MiniworldsController, MiniworldsState } from './controller'
import { Inspector } from './Inspector'
import type { MethodInfo } from './scenario'

interface Props {
  controller: MiniworldsController
  state: MiniworldsState
}

/**
 * The selected actor beside the class list: the same live values as under the world, plus its methods as buttons (the
 * ones the context menu on the world offers, without having to find the actor on the canvas first).
 */
export function ActorCard({ controller, state }: Props) {
  useLang()
  const actor = state.selected
  const handle = actor?.handle ?? null
  const [methods, setMethods] = useState<MethodInfo[]>([])

  useEffect(() => {
    if (handle === null) {
      setMethods([])
      return
    }
    let gone = false
    void controller.methodsOf(handle).then((list) => {
      if (!gone) setMethods(list)
    })
    return () => {
      gone = true
    }
  }, [controller, handle])

  if (!actor) return null
  // the class's own methods first: the engine's long list helps nobody while experimenting
  const own = methods.filter((m) => m.origin === actor.cls)
  const engine = methods.filter((m) => m.origin !== actor.cls)
  const call = (m: MethodInfo) => {
    const signature = `${m.name}(${m.params.map((p) => p.name).join(', ')})`
    return (
      <button key={m.name} type="button" title={t('miniworlds.actorCall', { call: signature })} onClick={() => void controller.invokeMethod(actor.handle, m)}>
        {signature}
      </button>
    )
  }
  return (
    <div class="actor-card">
      <Inspector actor={actor} inspection={state.inspection} onClose={() => void controller.select(null)} />
      {methods.length > 0 && (
        <div class="actor-methods" role="group" aria-label={t('miniworlds.actorMethods', { cls: actor.cls })}>
          <span class="mw-label">{t('miniworlds.actorMethodsLabel')}</span>
          {own.map(call)}
          {engine.length > 0 && (
            <details open={own.length === 0}>
              <summary class="small muted">{t('miniworlds.actorMoreMethods', { n: engine.length })}</summary>
              <div class="actor-methods-more">{engine.map(call)}</div>
            </details>
          )}
        </div>
      )}
    </div>
  )
}
