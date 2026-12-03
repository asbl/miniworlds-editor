import { describe, expect, it } from 'vitest'
import { splitClasses } from './split'
import { loadTemplates } from '../templates'

const split = (source: string, entry = 'main.py') => splitClasses({ [entry]: source }, { entry })
const reasons = (r: ReturnType<typeof splitClasses>) => Object.fromEntries(r.stayed.map((s) => [s.name, s.reason]))

describe('splitClasses: was umzieht', () => {
  it('macht aus jeder Klasse eine Datei und lässt die Anweisungen in der Startdatei', () => {
    const source = `class Welt:\n    pass\n\n\nclass Figur:\n    pass\n\n\nwelt = Welt()\nfigur = Figur()\n`
    const r = split(source)
    expect(r.ok).toBe(true)
    expect(r.moved.map((m) => m.to)).toEqual(['classes/Welt.py', 'classes/Figur.py'])
    expect(r.files['classes/Welt.py']).toBe('class Welt:\n    pass\n')
    expect(r.files['main.py']).toBe('from classes.Welt import Welt\n\n\nfrom classes.Figur import Figur\n\n\nwelt = Welt()\nfigur = Figur()\n')
  })

  it('gibt jeder Klasse nur die Importe mit, die sie benutzt', () => {
    const source = `import random\nimport miniworlds as mw\n\n\nclass Wuerfel(mw.Circle):\n    def act(self):\n        self.move(random.randint(1, 6))\n\n\nprint("fertig")\n`
    const r = split(source)
    expect(r.files['classes/Wuerfel.py']).toBe(
      'import random\nimport miniworlds as mw\n\n\nclass Wuerfel(mw.Circle):\n    def act(self):\n        self.move(random.randint(1, 6))\n',
    )
    // Die ursprünglichen Importe bleiben wegen möglicher Seiteneffekte stehen.
    expect(r.files['main.py']).toBe('import random\nimport miniworlds as mw\n\n\nfrom classes.Wuerfel import Wuerfel\n\n\nprint("fertig")\n')
  })

  it('lässt eine Unterklasse ihre Basisklasse importieren', () => {
    const source = `class Tier:\n    pass\n\n\nclass Hund(Tier):\n    pass\n`
    const r = split(source)
    expect(r.files['classes/Hund.py']).toBe('from classes.Tier import Tier\n\n\nclass Hund(Tier):\n    pass\n')
    expect(r.files['classes/Tier.py']).toBe('class Tier:\n    pass\n')
  })

  it('nimmt einen Dekorator mit und behält Kommentare und `__main__` in der Startdatei', () => {
    const source = `# oben\nclass A:\n    pass\n\n\n# unten\nif __name__ == "__main__":\n    A()\n`
    const r = split(source)
    expect(r.files['classes/A.py']).toBe('class A:\n    pass\n')
    expect(r.files['main.py']).toBe('# oben\nfrom classes.A import A\n\n\n# unten\nif __name__ == "__main__":\n    A()\n')
  })

  it('nimmt einen Wildcard-Import immer mit', () => {
    const source = `from miniworlds import *\n\n\nclass W(World):\n    pass\n`
    const r = split(source)
    expect(r.files['classes/W.py']).toContain('from miniworlds import *')
  })

  it('teilt auch eine Startdatei mit anderem Namen', () => {
    const source = `class A:\n    pass\n\n\nA()\n`
    const r = split(source, 'start.py')
    expect(r.files['start.py']).toBe('from classes.A import A\n\n\nA()\n')
    expect(r.files['classes/A.py']).toBe('class A:\n    pass\n')
  })
})

describe('splitClasses: was bleibt und warum', () => {
  it('behält eine Klasse, die eine Modul-Konstante benutzt', () => {
    const source = `FARBE = (1, 2, 3)\n\n\nclass A:\n    def on_setup(self):\n        self.fill_color = FARBE\n\n\nclass B:\n    pass\n`
    const r = split(source)
    expect(reasons(r)).toEqual({ A: 'module-level' })
    expect(r.stayed[0]?.detail).toBe('FARBE')
    expect(r.moved.map((m) => m.name)).toEqual(['B'])
    expect(r.files['main.py']).toContain('FARBE = (1, 2, 3)')
  })

  it('lässt eine Klasse mitbleiben, die von einer bleibenden abhängt', () => {
    const source = `FARBE = 1\n\n\nclass A:\n    def on_setup(self):\n        self.fill_color = FARBE\n\n\nclass B(A):\n    pass\n`
    const r = split(source)
    expect(reasons(r)).toEqual({ A: 'module-level', B: 'dependency' })
    expect(r.stayed.find((s) => s.name === 'B')?.detail).toBe('A')
    expect(r.moved).toEqual([])
    expect(r.files).toEqual({})
  })

  it('behält zwei Klassen, die sich gegenseitig brauchen, und teilt den Rest', () => {
    const source = `class A:\n    def mach(self):\n        return B()\n\n\nclass B:\n    def mach(self):\n        return A()\n\n\nclass C:\n    pass\n`
    const r = split(source)
    expect(reasons(r)).toEqual({ A: 'cycle', B: 'cycle' })
    expect(r.stayed[0]?.detail).toContain('→')
    expect(r.moved.map((m) => m.name)).toEqual(['C'])
    expect(r.files['main.py']).toContain('class A:')
  })

  it('meldet eine Klasse, die nicht auf der obersten Ebene steht', () => {
    const source = `if True:\n    class Versteckt:\n        pass\n\n\nclass Sichtbar:\n    pass\n`
    const r = split(source)
    expect(reasons(r)).toEqual({ Versteckt: 'nested' })
    expect(r.moved.map((m) => m.name)).toEqual(['Sichtbar'])
  })

  it('nimmt eine verschachtelte Klasse mit ihrer Klasse mit', () => {
    const source = `class Aussen:\n    class Innen:\n        pass\n`
    const r = split(source)
    expect(r.moved.map((m) => m.name)).toEqual(['Aussen'])
    expect(r.stayed).toEqual([])
    expect(r.files['classes/Aussen.py']).toBe('class Aussen:\n    class Innen:\n        pass\n')
  })

  it('meldet einen doppelten Klassennamen und einen unbrauchbaren Namen', () => {
    const source = `class A:\n    pass\n\n\nclass A:\n    pass\n\n\nclass Über:\n    pass\n`
    const r = split(source)
    expect(reasons(r)).toEqual({ A: 'duplicate', 'Über': 'name' })
    expect(r.moved).toEqual([])
  })

  it('rührt eine Datei mit Syntaxfehler nicht an', () => {
    const r = split('class A:\n    def x(self)\n        pass\n')
    expect(r.ok).toBe(false)
    expect(r.files).toEqual({})
    expect(r.problems[0]?.reason).toBe('syntax')
  })

  it('meldet eine fehlende Startdatei', () => {
    const r = splitClasses({ 'helfer.py': 'X = 1\n' })
    expect(r.ok).toBe(false)
    expect(r.problems[0]?.reason).toBe('missing')
  })

  it('überschreibt keine vorhandene Klassendatei', () => {
    const r = splitClasses({ 'main.py': 'class A:\n    pass\n', 'classes/A.py': 'class A:\n    pass\n' })
    expect(reasons(r)).toEqual({ A: 'existing-file' })
    expect(r.files).toEqual({})
  })

  it('ist nach dem ersten Lauf fertig: ein zweiter Lauf schreibt nichts', () => {
    const source = `import miniworlds as mw\n\n\nclass A(mw.World):\n    pass\n\n\nA().run()\n`
    const first = split(source)
    const texts = { ...first.files, 'main.py': first.files['main.py'] as string }
    const second = splitClasses(texts)
    expect(second.moved).toEqual([])
    expect(second.files).toEqual({})
  })
})

describe('splitClasses: die Vorlagen als Soll', () => {
  // Assemble each template in dependency order, then compare the class modules.
  const templates = loadTemplates()
  const normalize = (text: string) => {
    const lines = text.split('\n')
    let i = 0
    while (i < lines.length && /^(import|from)\s/.test(lines[i] as string)) i++
    const head = lines.slice(0, i).sort()
    return `${head.join('\n')}\n---\n${lines.slice(i).join('\n').replace(/\n+$/, '')}`
  }
  const single = (files: Record<string, string>) => {
    const imports = new Set<string>()
    const part = (text: string) => {
      const lines = text.split('\n')
      let i = 0
      while (i < lines.length && /^(import|from)\s/.test(lines[i] as string)) {
        const line = lines[i] as string
        if (!line.startsWith('from classes.')) imports.add(line)
        i++
      }
      return lines.slice(i).join('\n').replace(/^\n+/, '')
    }
    const classes = new Map<string, string>()
    const addClass = (path: string) => {
      if (classes.has(path)) return
      const code = files[path]!
      for (const match of code.matchAll(/^from classes\.(\w+) import /gm)) addClass(`classes/${match[1]}.py`)
      classes.set(path, part(code))
    }
    for (const path of Object.keys(files)) if (path.startsWith('classes/')) addClass(path)
    const main = part(files['main.py'] as string)
    return `${[...imports].sort().join('\n')}\n\n\n${[...classes.values()].join('\n\n\n')}\n\n\n${main}\n`
  }

  for (const template of templates) {
    it(`teilt die sicher verschiebbaren Klassen aus ${template.id}`, () => {
      const source = single(template.files)
      const r = splitClasses({ 'main.py': source })
      expect(r.ok).toBe(true)
      // Kopf uses the name apfel locally, which also exists at module level.
      const stays = template.id === 'schlange' ? ['classes/Kopf.py'] : []
      expect(Object.keys(r.files).sort()).toEqual(Object.keys(template.files)
        .filter((p) => p.endsWith('.py') && !stays.includes(p)).sort())
      if (stays.length) expect(r.stayed).toMatchObject([{ name: 'Kopf', reason: 'module-level', detail: 'apfel' }])
      for (const [path, text] of Object.entries(r.files)) {
        if (path === 'main.py') {
          expect(text).toContain((template.files[path] as string).split(/\n\s*\n/).at(-1)?.trim())
          for (const move of r.moved) expect(text).toContain(`from classes.${move.name} import ${move.name}`)
        } else {
          expect(normalize(text), path).toBe(normalize(template.files[path] as string))
        }
      }
    })
  }
})

describe('splitClasses: regression cases from the audit', () => {
  it('carries forward an import from an existing class module and future flags', () => {
    const source = 'from __future__ import annotations\nfrom classes.Base import Base\n\nclass Child(Base):\n    def clone(self) -> Child:\n        return Child()\n'
    const result = splitClasses({ 'main.py': source, 'classes/Base.py': 'class Base: pass\n' })
    expect(result.files['classes/Child.py']).toContain('from __future__ import annotations\nfrom classes.Base import Base\n')
  })

  it('leaves a class using a module binding even if another method shadows it', () => {
    const result = split('if True:\n    speed = 5\n\nclass Player:\n    def update(self):\n        return speed\n    def reset(self):\n        speed = 0\n')
    expect(result.stayed).toMatchObject([{ name: 'Player', reason: 'module-level', detail: 'speed' }])
  })

  it('leaves a class that would move a global write to the wrong module', () => {
    const source = 'class Player:\n    def update(self):\n        global score\n        score = 1\n\nPlayer().update()\nprint(score)\n'
    expect(split(source).stayed).toMatchObject([{ name: 'Player', reason: 'dynamic', detail: 'global' }])
  })

  it('does not pull later class definitions or imports forward', () => {
    const result = split('class A:\n    def make(self):\n        return B()\nclass B:\n    pass\nclass C:\n    def make(self):\n        return later()\nfrom helper import later\n')
    expect(reasons(result)).toEqual({ A: 'order', C: 'order' })
    expect(result.moved.map((move) => move.name)).toEqual(['B'])
  })

  it('preserves all text outside moved definitions, including multiline literals and imports', () => {
    const original = 'import setup_game\r\nclass Zebra: pass\r\nprint("middle")\r\nclass Ant: pass\r\nprint("""oben\r\n\r\n\r\nunten""")'
    expect(split(original).files['main.py']).toBe(original
      .replace('class Zebra: pass', 'from classes.Zebra import Zebra')
      .replace('class Ant: pass', 'from classes.Ant import Ant'))
  })
})
