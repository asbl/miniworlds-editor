import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { registeredBlock, sensorTargets, type Block } from '../blocks/insert'
import { build, EVENTS, matchesHandler } from '../events/events'
import { collectObjects, engineObjectKind, localHandlerSite, objectTargets, parseObjects, type ObjectKindOf } from './objects'

const apply = (doc: string, site: { from: number; to: number; insert: string }, code: string) =>
  doc.slice(0, site.from) + site.insert + code + doc.slice(site.to)

const block: Block = { id: 'act', group: 'flow', kind: 'method', code: 'def act(self):\n    ${1:pass}' }

describe('parseObjects', () => {
  it('finds top-level objects and their registered handlers', () => {
    const doc = `import miniworlds as mw
world = mw.World(400, 300)
ship = Actor((100, 100))

@ship.register
def act(self):
    self.move(1)

world.run()
`
    const objects = parseObjects(doc)
    expect(objects.map((o) => [o.name, o.typeName, o.kind, o.topLevel, o.handlers.map((h) => h.name)])).toEqual([
      ['world', 'World', 'world', true, []],
      ['ship', 'Actor', 'actor', true, ['act']],
    ])
    expect(objects[1]!.handlers[0]!.line).toBe(6)
  })

  it('finds chained constructors like Rectangle.from_topleft', () => {
    const objects = parseObjects('import miniworlds\nclick_area = miniworlds.Rectangle.from_topleft((1, 2), 3, 4)\n')
    expect(objects).toHaveLength(1)
    expect(objects[0]).toMatchObject({ name: 'click_area', className: 'miniworlds.Rectangle.from_topleft', typeName: 'Rectangle', kind: 'actor' })
  })

  it('finds objects in functions and loops, with their scope', () => {
    const doc = `world = World()

def fire():
    bullet = Circle((1, 2))
    @bullet.register
    def act(self):
        self.move()

for i in range(3):
    rock = Actor((i, i))
    @rock.register
    def act(self):
        self.remove()

world.run()
`
    const objects = parseObjects(doc)
    expect(objects.map((o) => [o.name, o.scope, o.topLevel])).toEqual([
      ['world', null, true],
      ['bullet', 'fire', false],
      ['rock', 'for i', false],
    ])
    expect(objects[1]!.handlers[0]!.name).toBe('act')
    expect(objects[2]!.handlers[0]!.name).toBe('act')
  })

  it('attaches a handler to the enclosing object even if an earlier function uses the same name', () => {
    const doc = `def unrelated():
    ship = Actor()
ship = World()
def setup():
    @ship.register
    def act(self):
        pass
`
    const [local, world] = parseObjects(doc)
    expect(local!.handlers).toEqual([])
    expect(world!.handlers.map((h) => h.name)).toEqual(['act'])
  })

  it('does not associate handlers on function parameters with a module object', () => {
    const doc = `ship = World()
def setup(ship):
    @ship.register
    def act(self):
        pass
`
    const [world] = parseObjects(doc)
    expect(world!.handlers).toEqual([])
  })

  it('infers the type of loop variables from list.append calls', () => {
    const doc = `pipes = []
pipes.append(Actor((1, 2)))
for pipe in pipes:
    @pipe.register
    def act(self):
        pass
`
    const [pipe] = parseObjects(doc)
    expect(pipe).toMatchObject({ name: 'pipe', typeName: 'Actor', kind: 'actor', topLevel: false })
    expect(pipe!.handlers[0]!.name).toBe('act')
  })

  it('reads message and sensor decorators with their arguments', () => {
    const doc = `player = Actor()
@player.register_message("burn")
def burn(self, sender):
    pass

@player.register_sensor(door)
def touch(self, door):
    pass
`
    const [player] = parseObjects(doc)
    expect(player!.handlers).toEqual([
      { name: 'burn', line: 3, endLine: 4, decorator: 'register_message', argument: 'burn', topLevel: true },
      { name: 'touch', line: 7, endLine: 8, decorator: 'register_sensor', argument: 'door', topLevel: true },
    ])
  })

  it.each(['sag "hi"', String.raw`a\b`, '${input}', '#{input}'])('recognizes a generated handler for %s', (message) => {
    const doc = 'player = Actor()\n'
    const built = build(EVENTS.find((e) => e.id === 'message')!, { message }, 'actor')
    const result = registeredBlock(doc, { ...block, ...built }, 'player')!
    const inserted = apply(doc, result.anchor, result.code.replace('${1:pass}', 'pass'))
    const handler = parseObjects(inserted)[0]!.handlers[0]!
    expect(matchesHandler(handler, built)).toBe(true)
    expect(inserted).not.toMatch(/[#$]\{/)
  })

  it('ignores non-objects, comments and strings; a later non-call assignment removes the object', () => {
    const doc = `state = "Actor()"
# ghost = Actor()
n = random.randint(1, 6)
ship = Actor()
ship = None
`
    expect(parseObjects(doc)).toEqual([])
  })
})

describe('object targets and insertion', () => {
  it('recognises engine objects before the API index has loaded', () => {
    expect(engineObjectKind('Actor')).toBe('actor')
    expect(engineObjectKind('Circle')).toBe('actor')
    expect(engineObjectKind('PhysicsWorld')).toBe('world')
    expect(engineObjectKind('HTTPServer')).toBeNull()
  })

  it('prefers a real object over a same-named non-object, and forgives a stale id', () => {
    const strict: ObjectKindOf = (name) => (name === 'World' ? 'world' : name === 'Actor' ? 'actor' : 'other')
    const doc = `def f():
    ship = HTTPServer()
world = World()
ship = Actor()
world.run()
`
    expect(objectTargets(doc, strict).map((t) => t.name)).toEqual(['world', 'ship'])
    const built = registeredBlock(doc, block, 'ship', strict)!
    expect(apply(doc, built.anchor, built.code)).toContain('ship = Actor()\n\n@ship.register')
    expect(apply(doc, built.anchor, built.code)).not.toContain('HTTPServer()\n\n@ship.register')

    const nested = 'world = World()\n\ndef fire():\n    bullet = Circle()\n\nworld.run()\n'
    const again = registeredBlock(nested, block, 'bullet@1')! // the line changed since the id was made
    expect(apply(nested, again.anchor, again.code)).toContain('    bullet = Circle()\n\n    @bullet.register')
  })

  it('does not offer loop variables without a place for a handler', () => {
    const doc = 'pipes = []\npipes.append(Actor())\nfor pipe in pipes:\n    pass\n'
    expect(objectTargets(doc).map((t) => t.name)).toEqual([])
  })

  it('takes the world.run() rather than an earlier unrelated run() call', () => {
    const doc = 'helper.run()\nworld = World()\nship = Actor()\nworld.run()\n'
    expect(objectTargets(doc).map((t) => t.name)).toEqual(['world', 'ship'])
  })

  it('inserts before the first world start, including a start under a main guard', () => {
    const first = 'world = World()\nplayer = Actor()\nworld.run()\n'
    const doc = first + 'other = World()\nother.run()\n'
    const result = registeredBlock(doc, block, 'player')!
    expect(result.anchor.from).toBe(first.indexOf('world.run()'))
    expect(objectTargets(doc).map((o) => o.name)).toEqual(['world', 'player'])

    const guard = 'if __name__ == "__main__":\n    world.run()\n'
    const guarded = 'world = World()\nplayer = Actor()\n' + guard
    const beforeGuard = registeredBlock(guarded, block, 'player')!
    expect(beforeGuard.anchor.from).toBe(guarded.indexOf(guard))

    const insideGuard = 'if __name__ == "__main__":\n    world = World()\n    player = Actor()\n    door = Actor()\n    world.run()\n    late = Actor()\n'
    const inside = registeredBlock(insideGuard, block, 'player')!
    expect(inside.anchor.insert).toBe('\n    ')
    expect(inside.anchor.from).toBe(insideGuard.indexOf('world.run()'))
    const objects = parseObjects(insideGuard)
    expect(sensorTargets(insideGuard, objects.find((o) => o.name === 'player')!, objects)).toEqual(['door'])
    expect(registeredBlock(insideGuard, block, 'late')).toBeNull()
  })

  it('finds a world start through main() and recognizes world bindings before reassignment', () => {
    const doc = 'player = Actor()\ndef main():\n    world = World()\n    local = Actor()\n    world.run()\nif __name__ == "__main__":\n    main()\n'
    expect(registeredBlock(doc, block, 'player')?.anchor.from).toBe(doc.indexOf('if __name__'))
    expect(registeredBlock(doc, block, 'local')?.anchor.from).toBe(doc.indexOf('world.run()'))

    const rebound = 'world = World()\nplayer = Actor()\nworld.run()\nworld = None\nother = World()\nother.run()\n'
    expect(registeredBlock(rebound, block, 'player')?.anchor.from).toBe(rebound.indexOf('world.run()'))
  })

  it('refuses module insertion at EOF if a world start cannot be located at its call site', () => {
    const doc = 'player = Actor()\nworld = World()\ndef main():\n    world.run()\nlaunch = main\nlaunch()\n'
    expect(registeredBlock(doc, block, 'player')).toBeNull()
  })

  it('rejects sensor targets and receivers possibly overwritten or deleted before registration', () => {
    const first = 'world = World()\nplayer = Actor()\ndoor = Actor()\n'
    for (const change of ['if True:\n    del door\n', 'if flag:\n    door = None\n']) {
      const doc = first + change + 'world.run()\n'
      const objects = parseObjects(doc)
      const player = objects.find((o) => o.name === 'player')!
      expect(sensorTargets(doc, player, objects)).toEqual([])
      const sensor = { ...block, registration: { decorator: 'register_sensor' as const, argument: 'door' } }
      expect(registeredBlock(doc, sensor, player.id)).toBeNull()
    }
    expect(registeredBlock(first + 'if True:\n    del player\nworld.run()\n', block, 'player')).toBeNull()
  })

  it('offers only sensor targets bound before the selected insertion point', () => {
    const doc = `world = World()
sign = Actor()
def spawn():
    coin = Actor()
    player = Actor()
    bonus = Actor()
spawn()
player = Actor()
door = Actor()
world.run()
late = Actor()
`
    const objects = parseObjects(doc)
    const [local, global] = objects.filter((o) => o.name === 'player')
    expect(sensorTargets(doc, local!, objects)).toEqual(['coin', 'sign'])
    expect(sensorTargets(doc, global!, objects)).toEqual(['sign', 'door'])
    const sensor = (argument: string): Block => ({ ...block, registration: { decorator: 'register_sensor', argument } })
    expect(registeredBlock(doc, sensor('door'), global!.id)).not.toBeNull()
    expect(registeredBlock(doc, sensor('door'), local!.id)).toBeNull()
    expect(registeredBlock(doc, sensor('late'), global!.id)).toBeNull()
  })

  it('does not use a global sensor target hidden by a function parameter or local binding', () => {
    const doc = `world = World()
parameter = Actor()
value = Actor()
visible = Actor()
def spawn(parameter):
    player = Actor()
    value = 0
spawn(None)
world.run()
`
    const objects = parseObjects(doc)
    const player = objects.find((o) => o.name === 'player')!
    expect(sensorTargets(doc, player, objects)).toEqual(['visible'])
  })

  it('keeps handlers that were seen before the assignment', () => {
    const doc = '@bullet.register\ndef act(self):\n    pass\nbullet = Circle()\n'
    expect(parseObjects(doc).find((o) => o.name === 'bullet')!.handlers.map((h) => h.name)).toEqual(['act'])
  })

  const doc = `world = World()

def fire():
    bullet = Circle((1, 2))
    @bullet.register
    def act(self):
        self.move()

world.run()
`
  it('offers only actor/world objects when a classifier is given', () => {
    const strict: ObjectKindOf = (name) => (name === 'World' || name === 'Circle' ? 'actor' : 'other')
    expect(objectTargets(doc, strict).map((t) => t.name)).toEqual(['world', 'bullet'])
    const withServer = 'world = World()\nserver = HTTPServer()\n'
    expect(objectTargets(withServer, strict).map((t) => t.name)).toEqual(['world'])
  })

  it('puts a handler for a local object after its assignment, inside the function', () => {
    const objects = parseObjects(doc)
    const bullet = objects.find((o) => o.name === 'bullet')!
    const site = localHandlerSite(doc, bullet)!
    expect(site.insert).toBe('\n\n    ')
    const inserted = apply(doc, site, '@bullet.register\ndef on_setup(self):\n    ${1:pass}\n')
    expect(inserted).toContain('bullet = Circle((1, 2))\n\n    @bullet.register\ndef on_setup(self):')
  })

  it('registers by object id and can use a message decorator', () => {
    const source = 'player = Actor()\n'
    const built = registeredBlock(source, { ...block, registration: { decorator: 'register_message', argument: 'burn' } }, 'player@1')!
    expect(apply(source, built.anchor, built.code)).toBe(
      'player = Actor()\n\n@player.register_message("burn")\ndef act(self):\n    ${1:pass}\n\n',
    )
  })

  it('registers a loop variable after its last handler', () => {
    const source = `for pipe in pipes:
    @pipe.register
    def act(self):
        pass
`
    const pipe = parseObjects(source).find((o) => o.name === 'pipe')!
    const built = registeredBlock(source, block, pipe.id)!
    expect(apply(source, built.anchor, built.code)).toContain('    def act(self):\n        pass\n\n    @pipe.register\ndef act(self):')
  })

  it('offers a chained constructor before run, but not an object created after run', () => {
    const doc = 'import miniworlds\nfit = miniworlds.Rectangle.from_topleft((1, 2), 3, 4)\nlate = Actor()\nfit.run()\nafter = Circle()\n'
    expect(objectTargets(doc).map((t) => [t.name, t.typeName])).toEqual([['fit', 'Rectangle'], ['late', 'Actor']])
    expect(registeredBlock(doc, block, 'after@5')).toBeNull()
  })
})

// The examples are the reason for this model; run these tests wherever the sibling checkout is present.
const examples = resolve('../miniworlds_examples/objects_first')
const canRead = (file: string) => existsSync(resolve(examples, file))
const source = (file: string) => readFileSync(resolve(examples, file), 'utf8')

describe.skipIf(!canRead('aircrafts/main.py'))('objects_first examples', () => {
  it('aircrafts: top-level world and aircraft, bullet and enemy in handlers', () => {
    const doc = source('aircrafts/main.py')
    const objects = collectObjects({ 'main.py': doc })
    const names = objects.map((o) => o.name)
    expect(names).toContain('world')
    expect(names).toContain('aircraft')
    expect(names).toContain('bullet')
    expect(names).toContain('enemy')
    const bullet = objects.find((o) => o.name === 'bullet')!
    expect(bullet).toMatchObject({ topLevel: false, scope: 'on_key_down', typeName: 'Circle' })
    expect(bullet.handlers.map((h) => h.name)).toEqual(['act', 'on_detecting_actor'])
    const built = registeredBlock(doc, block, bullet.id)!
    expect(apply(doc, built.anchor, built.code)).toContain('bullet = Circle(position)\n\n        @bullet.register\ndef act(self):')
  })

  it('asteroids: asteroid in a loop, laser inside a key handler', () => {
    const objects = collectObjects({ 'asteroids.py': source('asteroids/asteroids_object_based.py') })
    const asteroid = objects.find((o) => o.name === 'asteroid')!
    const laser = objects.find((o) => o.name === 'laser')!
    const player = objects.find((o) => o.name === 'player')!
    expect(asteroid).toMatchObject({ topLevel: false, scope: 'for i', typeName: 'Actor' })
    expect(laser).toMatchObject({ topLevel: false, scope: 'on_key_down_space', typeName: 'Actor' })
    expect(player).toMatchObject({ topLevel: true, scope: null, kind: 'actor' })
  })

  it('dialogs: click_area from a chained constructor, with a top-level handler', () => {
    const objects = collectObjects({ 'dialogs.py': source('dialogs/dialogs.py') })
    const clickArea = objects.find((o) => o.name === 'click_area')!
    expect(clickArea).toMatchObject({ typeName: 'Rectangle', topLevel: true, kind: 'actor' })
    expect(clickArea.handlers.map((h) => h.name)).toEqual(['on_clicked_left'])
    const doc = source('dialogs/dialogs.py')
    const built = registeredBlock(doc, block, clickArea.id)!
    expect(apply(doc, built.anchor, built.code)).toContain('@click_area.register\ndef act(self):\n    ${1:pass}\n\nworld.run()')
    // make_button's local object and handler are found too, not just the top-level ones
    expect(objects.find((o) => o.name === 'button')).toMatchObject({ scope: 'make_button', typeName: 'Rectangle' })
  })

  it('solar: planet inside a function', () => {
    const objects = collectObjects({ 'solar.py': source('solar/solar.py') })
    expect(objects.find((o) => o.name === 'planet')).toMatchObject({ scope: 'add_planet', typeName: 'Circle', topLevel: false })
  })

  it('rpg: message and sensor decorators keep their arguments', () => {
    const objects = collectObjects({ 'rpg.py': source('rpg/rpg.py') })
    const player = objects.find((o) => o.name === 'player')!
    const messages = player.handlers.filter((h) => h.decorator === 'register_message').map((h) => h.argument)
    const sensors = player.handlers.filter((h) => h.decorator === 'register_sensor').map((h) => h.argument)
    expect(messages).toEqual(['burn', 'open_door', 'Torch'])
    expect(sensors).toEqual(['door', 'torch'])
  })

  it('racing: sensor decorators on a top-level object', () => {
    const objects = collectObjects({ 'vector_driving.py': source('racing/vector_driving.py') })
    const player = objects.find((o) => o.name === 'player')!
    expect(player.handlers.filter((h) => h.decorator === 'register_sensor').map((h) => h.argument)).toEqual(['checkpoint', 'goal'])
  })
})
