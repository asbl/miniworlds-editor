import { describe, expect, it } from 'vitest'
import type { ClassModel } from '../uml/model'
import { parseObjects } from '../uml/objects'
import { EMPTY_FACTS, evaluate, parseCheck } from './checks'
import { suggestIdeas } from './suggest'
import { tipsFor } from './tips'

const cls = (name: string, methods: string[] = []) => ({ name, file: `classes/${name}.py`, line: 1, end_line: 3, bases: ['Actor'], kind: 'actor' as const, methods: methods.map((m) => ({ name: m, line: 2, visibility: '+' as const })), attributes: [] })
const model = (...classes: ClassModel['classes']): ClassModel => ({ classes, libraries: [], errors: [] })
const files = { 'classes/Fisch.py': 'class Fisch:\n    pass\n' }

describe('suggestIdeas', () => {
  it('suggests nothing for a program without figures', () => {
    expect(suggestIdeas(model(), {}, 'de')).toEqual([])
    expect(suggestIdeas(null, {}, 'de')).toEqual([])
  })

  it('offers at most four ideas, each with an automatic check', () => {
    const ideas = suggestIdeas(model(cls('Fisch'), cls('Hai')), files, 'de')
    expect(ideas).toHaveLength(4)
    expect(ideas[0]?.text).toContain('Fisch')
    expect(ideas.every((i) => parseCheck(i.check) !== null)).toBe(true)
  })

  it('leaves out what the program already does', () => {
    const m = model(cls('Fisch', ['on_key_pressed_left', 'on_detecting_actor']), cls('Hai'))
    const src = { 'classes/Fisch.py': 'self.add_costume("a.png")\nmw.Text((1,1),"x")\nself.remove()\nimport random', 'classes/Hai.py': 'class Hai: pass' }
    const texts = suggestIdeas(m, src, 'de').map((i) => i.text)
    expect(texts.some((x) => x.includes('Tastatur'))).toBe(false)
    expect(texts.some((x) => x.includes('Punktestand'))).toBe(false)
    expect(texts.some((x) => x.includes('Zufall'))).toBe(false)
  })

  it('objects-first programs get ideas from their objects', () => {
    const empty = model()
    const source = 'world = World()\nship = Actor()\n'
    const objects = parseObjects(source)
    const ideas = suggestIdeas(empty, { 'main.py': source }, 'de', objects)
    expect(ideas.some((i) => i.text.includes('Tastatur'))).toBe(true)
    expect(ideas.some((i) => i.check.type === 'image')).toBe(false) // no class to hold a costume
    expect(ideas.some((i) => i.text.includes('Fisch'))).toBe(false)

    const withKey = parseObjects('ship = Actor()\n@ship.register\ndef on_key_pressed_a(self):\n    pass\n')
    expect(suggestIdeas(empty, {}, 'de', withKey).some((i) => i.check.type === 'handler' && i.check.prefix === 'on_key')).toBe(false)

    const keyIdea = ideas.find((i) => i.check.type === 'handler' && i.check.prefix === 'on_key')!
    const env = { facts: EMPTY_FACTS, output: '', model: empty, files: {}, objects }
    expect(evaluate(keyIdea.check, env)).toBe(false)
    expect(evaluate(keyIdea.check, { ...env, objects: withKey })).toBe(true)

    // a project with classes is unchanged, even when it also creates objects
    const classObjects = parseObjects(source)
    expect(suggestIdeas(model(cls('Fisch')), files, 'de', classObjects).map((i) => i.text)).toEqual(suggestIdeas(model(cls('Fisch')), files, 'de').map((i) => i.text))
  })

  it('ticks an idea once the code does it', () => {
    const m = model(cls('Fisch'))
    const idea = suggestIdeas(m, files, 'en').find((i) => i.check.type === 'source' && i.check.contains === 'Text(')
    expect(idea).toBeDefined()
    const env = { facts: EMPTY_FACTS, output: '', model: m, files }
    expect(evaluate(idea!.check, env)).toBe(false)
    expect(evaluate(idea!.check, { ...env, files: { ...files, 'main.py': 'x = mw.Text((1, 1), "hi")' } })).toBe(true)
  })

  it('suggests a specific sensor in a project with an unrelated class', () => {
    const helper = { ...cls('Helper'), kind: 'other' as const }
    const source = 'class Helper: pass\nship = Actor()\ndoor = Actor()\n@ship.register\ndef on_detecting_left_border(self):\n    pass\n'
    const getIdeas = (doc: string) => suggestIdeas(model(helper), { 'main.py': doc }, 'de', parseObjects(doc, 'main.py'))
    const idea = getIdeas(source).find((i) => i.check.type === 'sensor')!
    expect(idea.check).toEqual({ type: 'sensor', path: 'main.py', receiver: 'ship', target: 'door' })
    expect(getIdeas(source + '@ship.register_sensor(door)\ndef open(self, other):\n    pass\n').some((i) => i.check.type === 'sensor')).toBe(false)
  })
})

describe('tipsFor', () => {
  const env = { facts: EMPTY_FACTS, output: '', model: model(cls('Fisch')), files }

  it('explains registered handlers on the actor, not the world', () => {
    const objects = parseObjects('world = World()\nship = Actor()\n')
    const env = { facts: EMPTY_FACTS, output: '', model: model(), files, objects }
    const tips = tipsFor({ type: 'handler', prefix: 'on_key', tip: 'key' }, env, 'de')
    expect(tips[0]).toContain('Tastatur')
    expect(tips[1]).toContain('@ship.register')
    expect(tips.join(' ')).not.toContain('@world.register')
    expect(tips.join(' ')).not.toContain('In die Klasse')
  })

  it('keeps class wording when a class project also creates objects', () => {
    const env = { facts: EMPTY_FACTS, output: '', model: model(cls('Fisch')), files, objects: parseObjects('ship = Actor()\n') }
    const tips = tipsFor({ type: 'handler', prefix: 'on_key', tip: 'key' }, env, 'de')
    expect(tips.join(' ')).toContain('In die Klasse')
  })

  it('gives two graded tips for an open check', () => {
    const tips = tipsFor({ type: 'handler', prefix: 'on_key', tip: 'key' }, env, 'de')
    expect(tips).toHaveLength(2)
    expect(tips[1]).toContain('def on_key_pressed_left')
  })

  it('takes the first open part of an "all" check', () => {
    const tips = tipsFor({ type: 'all', of: [{ type: 'class', name: 'Fisch' }, { type: 'class', name: 'Hai' }] }, env, 'en')
    expect(tips.join(' ')).toContain('Hai')
  })

  it('gives nothing for a check that is met', () => {
    expect(tipsFor({ type: 'class', name: 'Fisch' }, env, 'de')).toEqual([])
  })
})
