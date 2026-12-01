import events from './events.json'
import type { ObjectHandler, Registration } from '../uml/objects'
import { pythonString } from '../uml/pythonString'

/** The events a class can react to, as a pupil asks for them ("when the space key is pressed") and the method that answers. */

export type EventGroup = 'key' | 'mouse' | 'sense' | 'time'
export type ClassTarget = 'actor' | 'world'
export type Param = 'key' | 'class' | 'message' | 'object'

export interface EventDef {
  id: string
  group: EventGroup
  applies: ClassTarget[]
  /** Something the pupil chooses first: a key, another class, a message text or the object a sensor watches. */
  param?: Param
  /** The method; `{key}`, `{class}`, `{cls}` (lower case), `{message}` are filled in. CodeMirror snippet fields stay. */
  code: string
  /** The method's name, with the same placeholders: used to find out whether it exists already. */
  method: string
}

export const GROUPS: EventGroup[] = ['key', 'mouse', 'sense', 'time']

export const EVENTS = events as EventDef[]

export const eventsFor = (target: ClassTarget): EventDef[] => EVENTS.filter((e) => e.applies.includes(target))

/** Keys the engine knows (tools/keys.py), in the spelling of the event name. */
export const KEY_CHOICES = ['left', 'right', 'up', 'down', 'space', 'return', 'esc', 'tab', ...'abcdefghijklmnopqrstuvwxyz'.split('')]

export interface Choice {
  key?: string
  /** The class name as written (`Wand`). */
  className?: string
  message?: string
  /** The object a sensor watches (`door`). */
  object?: string
}

const fill = (template: string, choice: Choice): string =>
  template
    .replaceAll('{key}', choice.key ?? '')
    .replaceAll('{class}', choice.className ?? '')
    .replaceAll('{cls}', (choice.className ?? '').toLowerCase())
    .replaceAll('{object}', choice.object ?? '')
    .replaceAll('"{message}"', () => pythonString(choice.message ?? ''))

export interface Built {
  /** Name of the method that will be added. */
  method: string
  /** Snippet for the editor. */
  code: string
  /** Objects-first: a message handler uses `@object.register_message("…")`. */
  registration?: Registration
}

export function build(event: EventDef, choice: Choice, objectKind?: ClassTarget, worldMessageRegistration = false): Built {
  const built: Built = { method: fill(event.method, choice), code: fill(event.code, choice) }
  if (event.param === 'message' && choice.message &&
      (objectKind === 'actor' || (objectKind === 'world' && worldMessageRegistration))) {
    built.registration = { decorator: 'register_message', argument: choice.message }
    if (objectKind === 'world') {
      const name = choice.message.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
      built.method = name ? `receive_${name}` : 'receive_message'
    }
    built.code = `def ${built.method}(self, data):\n    \${1:pass}`
  }
  if (event.param === 'object' && choice.object) built.registration = { decorator: 'register_sensor', argument: choice.object }
  return built
}

/** Whether an object's registered handler is the one this event would add (message text included). */
export function matchesHandler(handler: Pick<ObjectHandler, 'name' | 'decorator' | 'argument'>, built: Built): boolean {
  if (built.registration) return handler.decorator === built.registration.decorator && handler.argument === built.registration.argument
  return handler.name === built.method && handler.decorator === 'register'
}

/** Is the choice complete (a key picked, a class picked, a message typed)? */
export function complete(event: EventDef, choice: Choice): boolean {
  if (event.param === 'key') return !!choice.key && KEY_CHOICES.includes(choice.key)
  if (event.param === 'class') return !!choice.className && /^[A-Za-z_][A-Za-z0-9_]*$/.test(choice.className)
  if (event.param === 'object') return !!choice.object && /^[A-Za-z_][A-Za-z0-9_]*$/.test(choice.object)
  if (event.param === 'message') return !!choice.message?.trim()
  return true
}
