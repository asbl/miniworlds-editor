import { describe, expect, it } from 'vitest'
import { MemoryFs } from '../workspace'
import { createProject } from '../project/create'
import { cleanRequirements, loadSettings, saveSettings, type KeyValue } from '../project/settings'
import { toPygameButton, toPygameKey, toPygameMod, toUnicode } from './keymap'
import { errorLocation, linkify } from './traceback'

const TB = `Traceback (most recent call last):
  File "/project/main.py", line 4, in <module>
    welt = Spielfeld(400, 300)
  File "/project/classes/Spielfeld.py", line 7, in __init__
    self.foo()
  File "/lib/python3.13/site-packages/miniworlds/x.py", line 10, in foo
AttributeError: no foo`

describe('traceback', () => {
  it('links only frames inside the project', () => {
    const lines = linkify(TB)
    const links = lines.flat().filter((s) => s.link)
    expect(links.map((s) => s.link)).toEqual([
      { path: 'main.py', line: 4 },
      { path: 'classes/Spielfeld.py', line: 7 },
    ])
    expect(lines[0]).toEqual([{ text: 'Traceback (most recent call last):' }])
    expect(lines[1]?.[0]).toEqual({ text: '  ' })
    expect(lines.flat().map((s) => s.text).join('')).toBe(TB.replace(/\n/g, ''))
  })
  it('finds the innermost project frame', () => {
    expect(errorLocation(TB)).toEqual({ path: 'classes/Spielfeld.py', line: 7 })
    expect(errorLocation('nothing here')).toBeNull()
    expect(errorLocation('File "/lib/x.py", line 3')).toBeNull()
  })
  it('handles syntax error output', () => {
    expect(errorLocation('  File "/project/classes/A.py", line 2\n    x =\n      ^\nSyntaxError: invalid syntax')).toEqual({ path: 'classes/A.py', line: 2, offset: 2 })
  })
  it('keeps the spot Python marked, counted from the end of the indentation', () => {
    const syntax = '  File "/project/main.py", line 2\n    if x = 5:\n       ^^^^^\nSyntaxError: invalid syntax. Maybe you meant \'==\' or \':=\' instead of \'=\'?'
    expect(errorLocation(syntax)).toEqual({ path: 'main.py', line: 2, offset: 3 })
    const runtime = 'Traceback (most recent call last):\n  File "/project/main.py", line 4, in <module>\n    z = y[0] + y[5]\n               ~^^^\nIndexError: list index out of range'
    expect(errorLocation(runtime)).toEqual({ path: 'main.py', line: 4, offset: 11 })
    // no marker line, or a marker under another frame: no offset
    expect(errorLocation('  File "/project/main.py", line 4, in <module>\n    z = 1 / 0\nZeroDivisionError: division by zero')).toEqual({ path: 'main.py', line: 4 })
  })
})

describe('keymap', () => {
  it('maps printable keys case-insensitively to ASCII', () => {
    expect(toPygameKey({ key: 'a', code: 'KeyA' })).toBe(97)
    expect(toPygameKey({ key: 'A', code: 'KeyA' })).toBe(97)
    expect(toPygameKey({ key: '5', code: 'Digit5' })).toBe(53)
    expect(toPygameKey({ key: ' ', code: 'Space' })).toBe(32)
  })
  it('maps arrows, function keys and modifiers to SDL codes', () => {
    expect(toPygameKey({ key: 'ArrowUp', code: 'ArrowUp' })).toBe(1073741906)
    expect(toPygameKey({ key: 'ArrowLeft', code: 'ArrowLeft' })).toBe(1073741904)
    expect(toPygameKey({ key: 'F1', code: 'F1' })).toBe(1073741882)
    expect(toPygameKey({ key: 'Shift', code: 'ShiftLeft' })).toBe(1073742049)
    expect(toPygameKey({ key: 'Enter', code: 'Enter' })).toBe(13)
  })
  it('ignores keys pygame does not know', () => {
    expect(toPygameKey({ key: 'Dead', code: 'Quote' })).toBeNull()
    expect(toPygameKey({ key: 'ü', code: 'BracketLeft' })).toBeNull()
    expect(toPygameKey({ key: 'F13', code: 'F13' })).toBeNull()
  })
  it('builds modifier masks, unicode and buttons', () => {
    expect(toPygameMod({ key: 'a', code: 'KeyA', shiftKey: true, ctrlKey: true })).toBe(65)
    expect(toUnicode({ key: 'a' })).toBe('a')
    expect(toUnicode({ key: 'ArrowUp' })).toBe('')
    expect([0, 1, 2].map(toPygameButton)).toEqual([1, 2, 3])
  })
})

describe('project settings', () => {
  const store = (): KeyValue => {
    const m = new Map<string, string>()
    return { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) }
  }
  const spec = { kind: 'project', name: 'Demo', miniworlds: null, worldName: 'W', actorName: 'A', worldVar: 'w', actorVar: 'a' } as const

  it('round-trips through project.toml and keeps name and entry', async () => {
    const fs = new MemoryFs()
    await createProject(fs, spec)
    await saveSettings(fs, 'project', 'Demo', store(), { miniworlds: '4.4.0.16', packages: ['requests'], entry: 'main.py' })
    expect(await loadSettings(fs, 'project', 'Demo', store())).toEqual({ miniworlds: '4.4.0.16', packages: ['requests'], entry: 'main.py' })
    expect(await fs.read('project.toml')).toContain('name = "Demo"')
    await saveSettings(fs, 'project', 'Demo', store(), { miniworlds: '4.4.0.16', packages: ['requests'], entry: 'start.py' })
    expect(await loadSettings(fs, 'project', 'Demo', store())).toEqual({ miniworlds: '4.4.0.16', packages: ['requests'], entry: 'start.py' })
    expect(await fs.read('project.toml')).toContain('entry = "start.py"')
  })
  it('keeps single-file projects free of project.toml', async () => {
    const fs = new MemoryFs()
    await createProject(fs, { ...spec, kind: 'legacy' })
    const kv = store()
    await saveSettings(fs, 'legacy', 'Alt', kv, { miniworlds: '4.3.0.1', packages: [], entry: 'main.py' })
    expect(await fs.exists('project.toml')).toBe(false)
    expect(await loadSettings(fs, 'legacy', 'Alt', kv)).toEqual({ miniworlds: '4.3.0.1', packages: [], entry: 'main.py' })
    expect(await loadSettings(fs, 'legacy', 'Other', kv)).toEqual({ miniworlds: null, packages: [], entry: 'main.py' })
  })
  it('a hand-edited project.toml keeps its comments and foreign keys when settings are saved', async () => {
    const fs = new MemoryFs()
    await fs.write('project.toml', '# Klasse 7b\n[project]\nname = "Spiel"  # Arbeitstitel\nentry = "main.py"\n\n[lehrer]\nnote = "nicht löschen"\n')
    await saveSettings(fs, 'project', 'Spiel', store(), { miniworlds: '4.4.0.16', packages: ['six==1.16'], entry: 'start.py' })
    const text = await fs.read('project.toml')
    expect(text).toContain('# Klasse 7b')
    expect(text).toContain('name = "Spiel"  # Arbeitstitel')
    expect(text).toContain('[lehrer]\nnote = "nicht löschen"')
    expect(text).toContain('entry = "start.py"')
    expect(text).toContain('miniworlds = "4.4.0.16"')
    expect(text).toContain('requires = ["six==1.16"]')
    // and the result still says what was asked for
    expect(await loadSettings(fs, 'project', 'Spiel', store())).toEqual({ miniworlds: '4.4.0.16', packages: ['six==1.16'], entry: 'start.py' })
  })
  it('survives a broken project.toml and corrupt stored JSON', async () => {
    const fs = new MemoryFs()
    await fs.write('project.toml', 'this is = = not toml')
    expect(await loadSettings(fs, 'project', 'X', store())).toEqual({ miniworlds: null, packages: [], entry: 'main.py' })
    const kv = store()
    kv.set('miniworlds-editor.settings.X', '{nope')
    expect(await loadSettings(fs, 'legacy', 'X', kv)).toEqual({ miniworlds: null, packages: [], entry: 'main.py' })
    await saveSettings(fs, 'project', 'X', store(), { miniworlds: null, packages: [], entry: 'main.py' }) // rewrites broken file
    expect(await fs.read('project.toml')).toContain('name = "X"')
    // what could not be read is kept, not thrown away
    expect(await fs.read('project.toml.broken')).toBe('this is = = not toml')
  })
  it('cleans requirement lists', () => {
    expect(cleanRequirements([' requests ', '', 'requests', 'six==1.16'])).toEqual(['requests', 'six==1.16'])
  })
})

import { canvasPoint } from './input'

describe('canvasPoint', () => {
  const size = { width: 400, height: 300 }
  it('maps client coordinates to bitmap pixels when the canvas is scaled', () => {
    expect(canvasPoint({ clientX: 110, clientY: 60 }, { left: 10, top: 10, width: 200, height: 150 }, size)).toEqual({ x: 200, y: 100 })
  })
  it('clamps to the bitmap and survives a zero-sized rect', () => {
    expect(canvasPoint({ clientX: -5, clientY: 999 }, { left: 0, top: 0, width: 400, height: 300 }, size)).toEqual({ x: 0, y: 299 })
    expect(canvasPoint({ clientX: 5, clientY: 5 }, { left: 0, top: 0, width: 0, height: 0 }, size)).toEqual({ x: 5, y: 5 })
  })
})
