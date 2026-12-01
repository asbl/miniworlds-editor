import { describe, expect, it } from 'vitest'
import { build, complete, EVENTS, eventsFor, KEY_CHOICES, matchesHandler } from './events'

const event = (id: string) => EVENTS.find((e) => e.id === id)!

describe('events', () => {
  it('has unique ids and every parameter placeholder is covered', () => {
    expect(new Set(EVENTS.map((e) => e.id)).size).toBe(EVENTS.length)
    for (const e of EVENTS) {
      if (/\{key\}/.test(e.code)) expect(e.param).toBe('key')
      if (/\{class\}|\{cls\}/.test(e.code)) expect(e.param).toBe('class')
      if (/\{message\}/.test(e.code)) expect(e.param).toBe('message')
    }
  })

  it('offers actor-only events only to actors', () => {
    expect(eventsFor('world').some((e) => e.id === 'clicked')).toBe(false)
    expect(eventsFor('actor').some((e) => e.id === 'clicked')).toBe(true)
    expect(eventsFor('world').some((e) => e.id === 'worldClick')).toBe(true)
  })

  it('builds the method for a key', () => {
    expect(build(event('keyDown'), { key: 'space' })).toEqual({ method: 'on_key_down_space', code: 'def on_key_down_space(self):\n    ${1:pass}' })
  })

  it('writes the class name in lower case into a sensor event', () => {
    expect(build(event('touchClass'), { className: 'Wand' }).method).toBe('on_detecting_wand')
  })

  it('escapes a message', () => {
    expect(build(event('message'), { message: 'sag "hi"' }).code).toContain('== "sag \\"hi\\""')
  })

  it('uses the generic handler for worlds and the payload handler for actors', () => {
    const choice = { message: 'Start' }
    const world = build(event('message'), choice, 'world')
    expect(world.registration).toBeUndefined()
    expect(world.code).toContain('if message == "Start"')
    const actor = build(event('message'), choice, 'actor')
    expect(actor.registration).toEqual({ decorator: 'register_message', argument: 'Start' })
    expect(actor.code).toBe('def on_message(self, data):\n    ${1:pass}')
  })

  it('generates separate exact world handlers when the engine offers them', () => {
    const open = build(event('message'), { message: 'Open' }, 'world', true)
    const close = build(event('message'), { message: 'Close' }, 'world', true)
    expect(open.code).toBe('def receive_open(self, data):\n    ${1:pass}')
    expect(matchesHandler({ name: open.method, ...open.registration! }, close)).toBe(false)
    expect(matchesHandler({ name: open.method, ...open.registration! }, open)).toBe(true)
  })

  it('builds a sensor handler with the watched object as decorator argument', () => {
    expect(build(event('sensor'), { object: 'door' })).toEqual({
      method: 'on_detecting_door',
      code: 'def on_detecting_door(self, other):\n    ${1:pass}',
      registration: { decorator: 'register_sensor', argument: 'door' },
    })
    expect(complete(event('sensor'), { object: 'a b' })).toBe(false)
    expect(complete(event('sensor'), { object: 'door' })).toBe(true)
  })

  it('distinguishes message handlers by their text', () => {
    const burn = build(event('message'), { message: 'burn' }, 'actor')
    const open = build(event('message'), { message: 'open' }, 'actor')
    expect(matchesHandler({ name: 'on_message', decorator: 'register_message', argument: 'burn' }, burn)).toBe(true)
    expect(matchesHandler({ name: 'burn_torch', decorator: 'register_message', argument: 'burn' }, burn)).toBe(true)
    expect(matchesHandler({ name: 'on_message', decorator: 'register_message', argument: 'burn' }, open)).toBe(false)
    expect(matchesHandler({ name: 'on_message', decorator: 'register', argument: undefined }, burn)).toBe(false)
    const sensor = build(event('sensor'), { object: 'door' })
    expect(matchesHandler({ name: 'ask_open_door', decorator: 'register_sensor', argument: 'door' }, sensor)).toBe(true)
    expect(matchesHandler({ name: 'ask_open_door', decorator: 'register_sensor', argument: 'torch' }, sensor)).toBe(false)
    const act = build(event('act'), {})
    expect(matchesHandler({ name: 'act', decorator: 'register' }, act)).toBe(true)
  })

  it('knows when a choice is complete', () => {
    expect(complete(event('keyDown'), {})).toBe(false)
    expect(complete(event('keyDown'), { key: 'left' })).toBe(true)
    expect(complete(event('keyDown'), { key: 'ä' })).toBe(false)
    expect(complete(event('touchClass'), { className: 'Wand' })).toBe(true)
    expect(complete(event('touchClass'), { className: 'a b' })).toBe(false)
    expect(complete(event('message'), { message: ' ' })).toBe(false)
    expect(complete(event('act'), {})).toBe(true)
  })

  it('offers only keys the engine has', () => {
    expect(KEY_CHOICES).toContain('space')
    expect(KEY_CHOICES).not.toContain('1')
  })
})
