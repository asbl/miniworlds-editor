import { t, type MessageKey } from '../i18n'
import type { RegistrationDecorator } from '../uml/objects'

/** Fixed method names → event id. Checked before the patterns: `on_key_down` must win over `on_key_down_space`. */
const EXACT: Record<string, string> = {
  on_key_down: 'keyAny',
  on_clicked_left: 'clicked',
  on_clicked_right: 'clickedRight',
  on_mouse_enter: 'mouseEnter',
  on_mouse_leave: 'mouseLeave',
  on_mouse_left: 'worldClick',
  on_mouse_motion: 'worldMove',
  on_detecting_actor: 'touchAny',
  on_detecting_borders: 'border',
  on_detecting_not_on_world: 'offWorld',
  act: 'act',
  on_setup: 'setup',
  on_message: 'message',
}

/** Method names with a parameter (key, class, object) → event id. */
const PATTERNS: Array<[RegExp, string]> = [
  [/^on_key_down_.+$/, 'keyDown'],
  [/^on_key_pressed_.+$/, 'keyHeld'],
  [/^on_key_up_.+$/, 'keyUp'],
  [/^on_not_detecting_.+$/, 'leaveClass'],
  [/^on_detecting_.+$/, 'touchClass'],
]

/** The event id behind a registered handler's method name, or null for names the assistant does not know. */
export function eventId(name: string, decorator?: RegistrationDecorator): string | null {
  if (decorator === 'register_sensor') return 'sensor'
  if (decorator === 'register_message') return 'message'
  return EXACT[name] ?? PATTERNS.find(([re]) => re.test(name))?.[1] ?? null
}

/** The readable label for a handler ("In jedem Schritt" for `act`); null when the name is not a known event. */
export function eventLabel(name: string, decorator?: RegistrationDecorator): string | null {
  const id = eventId(name, decorator)
  return id ? t(`event.${id}` as MessageKey) : null
}
