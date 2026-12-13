import { describe, expect, it } from 'vitest'
import { getLang, setLang } from '../i18n'
import { eventId, eventLabel } from './eventLabel'

describe('eventLabel', () => {
  it('maps fixed method names to their event', () => {
    expect(eventId('act')).toBe('act')
    expect(eventId('on_setup')).toBe('setup')
    expect(eventId('on_clicked_left')).toBe('clicked')
    expect(eventId('on_mouse_left')).toBe('worldClick')
    expect(eventId('on_detecting_actor')).toBe('touchAny')
    expect(eventId('on_detecting_borders')).toBe('border')
    expect(eventId('on_detecting_not_on_world')).toBe('offWorld')
    expect(eventId('on_message')).toBe('message')
  })

  it('maps parameterized names by pattern, exact matches first', () => {
    expect(eventId('on_key_down')).toBe('keyAny')
    expect(eventId('on_key_down_space')).toBe('keyDown')
    expect(eventId('on_key_pressed_a')).toBe('keyHeld')
    expect(eventId('on_key_up_return')).toBe('keyUp')
    expect(eventId('on_detecting_krabbe')).toBe('touchClass')
    expect(eventId('on_not_detecting_wand')).toBe('leaveClass')
  })

  it('uses the registration decorator when there is one', () => {
    expect(eventId('on_detecting_door', 'register_sensor')).toBe('sensor')
    expect(eventId('receive_hallo', 'register_message')).toBe('message')
  })

  it('returns null for unknown names instead of guessing', () => {
    expect(eventId('fressen')).toBe(null)
    expect(eventId('on_something_else')).toBe(null)
    expect(eventLabel('fressen')).toBe(null)
  })

  it('labels a known handler in the selected language', () => {
    const previous = getLang()
    try {
      setLang('de', false)
      expect(eventLabel('act')).toBe('In jedem Schritt')
      expect(eventLabel('on_key_down_space')).toBe('Beim Drücken einer Taste (einmal)')
      setLang('en', false)
      expect(eventLabel('act')).toBe('On every step')
      expect(eventLabel('on_key_down_space')).toBe('When a key is pressed (once)')
    } finally {
      setLang(previous, false)
    }
  })
})
