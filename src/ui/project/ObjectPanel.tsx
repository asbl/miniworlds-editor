import { t } from '../../i18n'
import type { ModelObject, ObjectHandler } from '../../uml/objects'

interface Props {
  objects: ModelObject[]
  /** The object at the cursor (marked in the list). */
  cursor: ModelObject | null
  onSelect: (object: ModelObject, line?: number) => void
  onReact: (object: ModelObject) => void
}

const decoratorText = (object: ModelObject, handler: ObjectHandler): string => {
  if (handler.decorator === 'register_message') return t('objects.handlerMessage', { name: object.name, argument: handler.argument ?? '' })
  if (handler.decorator === 'register_sensor') return t('objects.handlerSensor', { name: object.name, argument: handler.argument ?? '' })
  return `@${object.name}.register`
}

/** Objects-first projects: the objects in the source and the handlers already attached to them. */
export function ObjectPanel({ objects, cursor, onSelect, onReact }: Props) {
  if (objects.length === 0) return <p class="uml-empty">{t('objects.empty')}</p>
  const files = new Map<string, ModelObject[]>()
  for (const object of objects) files.set(object.file, [...(files.get(object.file) ?? []), object])
  return (
    <div class="object-panel">
      {[...files].map(([file, list]) => (
        <section class="object-file" key={file}>
          <h3 class="object-file-name" title={file}>{file}</h3>
          <ul class="object-list">
            {list.map((object) => (
              <li class={object === cursor ? 'object-row is-cursor' : 'object-row'} key={object.id}>
                <div class="object-head">
                  <button type="button" class="object-open" title={`${file}, ${t('uml.line', { n: object.line })}`} onClick={() => onSelect(object)}>
                    <span class="object-name">{object.name}</span>
                    <span class="object-type">{object.typeName || '?'}</span>
                    <span class={`object-kind ${object.kind}`}>
                      {t(object.kind === 'world' ? 'objects.kind.world' : 'objects.kind.actor')}
                    </span>
                  </button>
                  <button type="button" class="object-react" onClick={() => onReact(object)}>
                    {t('objects.react')}
                  </button>
                </div>
                {object.scope && <div class="object-scope">{t('objects.scope', { scope: object.scope })}</div>}
                {object.handlers.length > 0 && (
                  <ul class="object-handlers">
                    {object.handlers.map((handler) => (
                      <li key={`${handler.line}:${handler.name}`}>
                        <button type="button" class="object-handler" title={t('uml.line', { n: handler.line })} onClick={() => onSelect(object, handler.line)}>
                          <span class="object-handler-decorator">{decoratorText(object, handler)}</span>
                          <span class="object-handler-name">{handler.name}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
