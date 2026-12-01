import { t, type Lang, type MessageKey } from '../i18n'
import type { ClassModel } from '../uml/model'
import { classImagePath } from '../project/classImage'
import { classSource } from '../uml/model'
import type { ModelObject } from '../uml/objects'
import { sensorTargets } from '../blocks/insert'
import { evaluate, EMPTY_FACTS, type Check } from './checks'

export interface Idea {
  text: string
  check: Check
}

const MAX_IDEAS = 4

/**
 * Next steps for a program that came without tasks (a pupil's own, imported, or a fresh one): small things miniworlds is
 * good at that the code does not use yet. Each comes with an automatic check, so it ticks itself when the pupil has done it.
 * Ideas the program already satisfies are left out.
 *
 * A sensor idea is tied to a pair of named instances and to their file.
 */
export function suggestIdeas(model: ClassModel | null, files: Record<string, string>, lang?: Lang, objects: readonly ModelObject[] = []): Idea[] {
  const classes = model?.classes.filter((c) => c.kind === 'actor') ?? []
  const objectActors = objects.filter((o) => o.kind === 'actor')
  const byObjects = objectActors.length > 0 && classes.length === 0
  const actors = byObjects ? objectActors : classes
  const first = actors[0]
  if (!model || !first) return []
  const say = (key: MessageKey, params: Record<string, string | number> = {}) => t(key, params, lang)
  const source = (needle: string) => Object.entries(files).some(([path, text]) => path.endsWith('.py') && text.includes(needle))
  const env = { facts: EMPTY_FACTS, output: '', model, files, objects }
  const touch = (): Idea | null => {
    if (byObjects) {
      for (const receiver of objectActors) {
        const doc = files[receiver.file]
        if (doc === undefined) continue
        const sameFile = objects.filter((o) => o.file === receiver.file)
        if (sameFile.some((o) => o.id !== receiver.id && o.name === receiver.name && o.scope === receiver.scope)) continue
        const target = sensorTargets(doc, receiver, sameFile)[0]
        if (!target) continue
        const check: Check = { type: 'sensor', path: receiver.file, receiver: receiver.name, target,
          ...(receiver.scope ? { scope: receiver.scope } : {}) }
        return { text: say('idea.touch.object', { receiver: receiver.name, target }), check }
      }
      return null
    }
    return classes.length > 1 && !source('detect')
      ? { text: say('idea.touch', { a: first.name, b: classes[1]!.name }), check: { type: 'handler', prefix: 'on_detecting', tip: 'touch' } }
      : null
  }
  const candidates: (Idea | null)[] = [
    { text: say('idea.key', { cls: first.name }), check: { type: 'handler', prefix: 'on_key', tip: 'key' } },
    (() => {
      if (byObjects) return null // an object has no class source to hold a costume
      const bare = classes.find((c) => classImagePath(classSource(c, files)) === null)
      return bare ? { text: say('idea.image', { cls: bare.name }), check: { type: 'image', cls: bare.name } as Check } : null
    })(),
    touch(),
    source('Text(') ? null : { text: say('idea.text'), check: { type: 'source', contains: 'Text(', tip: 'text' } },
    source('.remove(') ? null : { text: say('idea.remove'), check: { type: 'source', contains: '.remove(', tip: 'remove' } },
    source('random') ? null : { text: say('idea.random'), check: { type: 'source', contains: 'random', tip: 'random' } },
  ]
  return candidates.filter((c): c is Idea => c !== null && !evaluate(c.check, env)).slice(0, MAX_IDEAS)
}
