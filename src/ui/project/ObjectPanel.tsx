import { t } from '../../i18n'
import { eventLabel } from '../../events/eventLabel'
import type { ModelClass } from '../../uml/model'
import type { ModelObject, ObjectHandler } from '../../uml/objects'
import type { ModelStatus } from '../../uml/useModel'

interface Props {
  objects: ModelObject[]
  /** The object at the cursor (marked in the list). */
  cursor: ModelObject | null
  onSelect: (object: ModelObject, line?: number) => void
  status: ModelStatus
  classFor: ReadonlyMap<ModelObject, ModelClass>
  filter: string | null
  onClear: () => void
  onClass: (info: ModelClass) => void
  onReact?: (object: ModelObject) => void
}

const decoratorText = (object: ModelObject, handler: ObjectHandler): string => {
  if (handler.decorator === 'register_message') return t('objects.handlerMessage', { name: object.name, argument: handler.argument ?? '' })
  if (handler.decorator === 'register_sensor') return t('objects.handlerSensor', { name: object.name, argument: handler.argument ?? '' })
  return `@${object.name}.register`
}

/** Objects-first projects: the objects in the source and the handlers already attached to them. */
export function ObjectPanel({ objects, cursor, status, classFor, filter, onClear, onClass, onSelect, onReact }: Props) {
  const files = new Map<string, ModelObject[]>()
  for (const object of objects) {
    if (filter && classFor.get(object)?.name !== filter) continue
    const list = files.get(object.file) ?? []
    list.push(object)
    files.set(object.file, list)
  }
  return (
    <div class="object-panel">
      <div class="object-head">
        <h2 class="object-heading">{t('objects.inCode')}{filter && ` · ${filter}`}</h2>
        {filter && <button type="button" class="object-link" onClick={onClear}>{t('objects.showAll')}</button>}
      </div>
      {status !== 'ready' ? <p class="uml-empty">{t(`objects.${status}`)}</p> : files.size === 0 && (
        <p class="uml-empty">{t(filter ? 'objects.noMatch' : 'objects.empty')}</p>
      )}
      {status === 'ready' && [...files].map(([file, list]) => (
        <section class="object-file" key={file}>
          <h3 class="object-file-name" title={file}>{file}</h3>
          <ul class="object-list">
            {list.map((object) => {
              const info = classFor.get(object)
              return (
              <li class={object === cursor ? 'object-row is-cursor' : 'object-row'} key={object.id}>
                <div class="object-head">
                  <button type="button" class="object-open" title={`${file}, ${t('uml.line', { n: object.line })}`} onClick={() => onSelect(object)}>
                    <span class="object-name">{object.name}</span>
                    <span class={`object-kind ${object.kind}`}>
                      {t(object.kind === 'world' ? 'objects.kind.world' : 'objects.kind.actor')}
                    </span>
                  </button>
                  {info ? (
                    <button type="button" class="object-type object-link" aria-label={t('uml.class', { name: info.name })} onClick={() => onClass(info)}>{info.name}</button>
                  ) : <span class="object-type">{object.typeName || '?'}</span>}
                  {onReact && <button type="button" class="object-react" onClick={() => onReact(object)}>
                    {t('uml.actions.react')}
                  </button>}
                </div>
                {object.scope && <div class="object-scope">{t('objects.scope', { scope: object.scope })}</div>}
                {object.handlers.length > 0 && (
                  <ul class="object-handlers">
                    {object.handlers.map((handler) => (
                      <li key={`${handler.line}:${handler.name}`}>
                        <button type="button" class="object-handler" title={t('uml.line', { n: handler.line })} onClick={() => onSelect(object, handler.line)}>
                          <span>{eventLabel(handler.name, handler.decorator) ?? handler.name}</span>
                          <span class="object-handler-decorator">{decoratorText(object, handler)} · {handler.name}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
